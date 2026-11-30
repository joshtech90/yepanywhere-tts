import { homedir } from "node:os";
import {
  type SDKMessage as AgentSDKMessage,
  type Options,
  type Settings,
  query,
} from "@anthropic-ai/claude-agent-sdk";
import { HELPER_SIDE_MODEL_CHEAPEST } from "@yep-anywhere/shared";
import {
  boundAutoTitleExcerpt,
  createAutoTitlePrompt,
} from "./auto-title-prompt.js";
import { resolveLocalClaudeCodeExecutable } from "./claude-executable.js";
import type { SummaryGenerationRequest } from "./types.js";

/** One-shot helper query budgets. Both are non-persisted, single-turn calls. */
const SIDE_SESSION_RECAP_TIMEOUT_MS = 20_000;
const SIDE_SESSION_TITLE_TIMEOUT_MS = 30_000;

export interface ClaudeSideSessionSummaryHooks {
  baseOptions: Partial<Options>;
  extractAssistantText: (content: unknown) => string;
  getEnv: (model?: string) => Record<string, string | undefined>;
  getSettings: (model?: string) => Settings | undefined;
  getDisallowedToolOptions: (
    model?: string,
  ) => Pick<Options, "disallowedTools">;
}

export async function generateClaudeSideSessionSummary(
  request: Extract<SummaryGenerationRequest, { strategy: "side-session" }>,
  hooks: ClaudeSideSessionSummaryHooks,
): Promise<{ text: string }> {
  if (request.purpose === "session-retitle") {
    return { text: await generateSideSessionTitle(request, hooks) };
  }
  return {
    text: await generateSideSessionRecap(
      request.recentAssistantText,
      hooks,
      request.model,
    ),
  };
}

/**
 * Name a session from its opening turns. Runs the same non-persisted helper
 * query as the recap path — nothing lands in the source session's JSONL and
 * no fork is created, so a stopped session stays stopped.
 * See topics/auto-session-title.md.
 */
async function generateSideSessionTitle(
  request: Extract<
    SummaryGenerationRequest,
    { purpose: "session-retitle"; strategy: "side-session" }
  >,
  hooks: ClaudeSideSessionSummaryHooks,
): Promise<string> {
  const excerpt = boundAutoTitleExcerpt(request.transcriptExcerpt);
  if (!excerpt) {
    throw new Error("No transcript excerpt to title");
  }

  const text = await runSideSessionHelper(
    {
      userPrompt: createAutoTitlePrompt({
        transcriptExcerpt: excerpt,
        currentTitle: request.currentTitle,
        lengthTarget: request.lengthTarget,
        language: request.language,
      }),
      systemPrompt:
        "You name conversations. Reply with the title only, no preamble.",
      model: request.model,
      timeoutMs: SIDE_SESSION_TITLE_TIMEOUT_MS,
      signal: request.signal,
    },
    hooks,
  );

  const cleaned = text.trim();
  if (!cleaned) {
    throw new Error("Title generation returned empty text");
  }
  return cleaned;
}

async function generateSideSessionRecap(
  recentAssistantText: string[],
  hooks: ClaudeSideSessionSummaryHooks,
  model?: string,
): Promise<string> {
  const trimmed = recentAssistantText
    .map((text) => text.trim())
    .filter((text) => text.length > 0);
  if (trimmed.length === 0) {
    throw new Error("No recent assistant text to summarize");
  }

  // Bound the input. The recent buffer is already small per entry, but
  // cap total to keep the ephemeral query cheap and well within the
  // helper context window even on long sessions.
  const MAX_TOTAL_CHARS = 6000;
  let total = 0;
  const tail: string[] = [];
  for (let i = trimmed.length - 1; i >= 0; i--) {
    const entry = trimmed[i] ?? "";
    if (total + entry.length > MAX_TOTAL_CHARS) {
      break;
    }
    tail.unshift(entry);
    total += entry.length;
  }
  if (tail.length === 0) {
    // The most recent entry alone exceeded the cap; take its tail.
    const last = trimmed[trimmed.length - 1] ?? "";
    tail.push(last.slice(-MAX_TOTAL_CHARS));
  }

  const transcript = tail
    .map((text, idx) => `--- Assistant turn ${idx + 1} ---\n${text}`)
    .join("\n\n");
  const userPrompt = [
    "The user stepped away and is coming back. Recap in under 40 words,",
    "1-2 plain sentences, no markdown. Lead with the overall thrust of what",
    "the assistant did or is doing; mention any pending next action.",
    "Do not greet, do not ask a question, do not add a sign-off.",
    "",
    "Recent assistant output:",
    transcript,
  ].join("\n");

  const text = await runSideSessionHelper(
    {
      userPrompt,
      systemPrompt:
        "You are a recap helper. Reply with the recap text only, no preamble.",
      model,
      timeoutMs: SIDE_SESSION_RECAP_TIMEOUT_MS,
    },
    hooks,
  );

  const cleaned = text
    .replace(/\s*\(disable recaps in \/config\)\s*$/u, "")
    .trim();
  if (!cleaned) {
    throw new Error("Recap generation returned empty text");
  }
  return cleaned;
}

/**
 * Run a one-shot, non-persisted helper query and return its assistant text.
 *
 * `persistSession: false` keeps the helper turn out of every transcript, and
 * `maxTurns: 1` keeps it to a single reply. The `cheapest` helper token maps
 * to Haiku for Claude. It only ever answers with text, so it gets no
 * built-in tools and no MCP servers: its prompt carries transcript text, and
 * it runs outside any session sandbox.
 */
async function runSideSessionHelper(
  args: {
    userPrompt: string;
    systemPrompt: string;
    model?: string;
    timeoutMs: number;
    signal?: AbortSignal;
  },
  hooks: ClaudeSideSessionSummaryHooks,
): Promise<string> {
  const abortController = new AbortController();
  const abortFromCaller = () => abortController.abort();
  if (args.signal?.aborted) {
    abortController.abort();
  } else {
    args.signal?.addEventListener("abort", abortFromCaller, { once: true });
  }
  const timeout = setTimeout(() => abortController.abort(), args.timeoutMs);
  timeout.unref?.();

  const userPrompt = args.userPrompt;
  async function* singlePrompt(): AsyncGenerator<{
    type: "user";
    message: { role: "user"; content: string };
    parent_tool_use_id: null;
    session_id: string;
  }> {
    yield {
      type: "user",
      message: { role: "user", content: userPrompt },
      parent_tool_use_id: null,
      session_id: "",
    };
  }

  const helperModel =
    args.model === HELPER_SIDE_MODEL_CHEAPEST ? "haiku" : args.model;

  try {
    const sdkQuery = query({
      prompt: singlePrompt(),
      options: {
        ...hooks.baseOptions,
        cwd: homedir(),
        abortController,
        permissionMode: "default",
        persistSession: false,
        pathToClaudeCodeExecutable: resolveLocalClaudeCodeExecutable(),
        env: hooks.getEnv(helperModel),
        settings: hooks.getSettings(helperModel),
        ...hooks.getDisallowedToolOptions(helperModel),
        tools: [],
        mcpServers: {},
        strictMcpConfig: true,
        model: helperModel,
        maxTurns: 1,
        systemPrompt: args.systemPrompt,
      },
    });

    let text = "";
    for await (const message of sdkQuery as AsyncIterable<AgentSDKMessage>) {
      if (
        message.type === "assistant" &&
        typeof message.message?.content !== "undefined"
      ) {
        text += hooks.extractAssistantText(message.message.content);
      }
      if (message.type === "result") {
        break;
      }
    }
    return text;
  } finally {
    clearTimeout(timeout);
    abortController.abort();
    args.signal?.removeEventListener("abort", abortFromCaller);
  }
}
