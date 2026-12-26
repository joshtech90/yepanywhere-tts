import { homedir } from "node:os";
import {
  type SDKMessage as AgentSDKMessage,
  query,
} from "@anthropic-ai/claude-agent-sdk";
import { HELPER_SIDE_MODEL_CHEAPEST } from "@yep-anywhere/shared";
import {
  boundAutoTitleExcerpt,
  createAutoTitlePrompt,
} from "./auto-title-prompt.js";
import { resolveLocalClaudeCodeExecutable } from "./claude-executable.js";
import { extractClaudeAssistantText } from "./claude-helper-sessions.js";
import type { ClaudeProviderHost } from "./claude-provider-host.js";
import { DEFAULT_CLAUDE_PROVIDER_GENERATION_OPTIONS } from "./claude-session-options.js";
import type { SummaryGenerationRequest } from "./types.js";

const SIDE_SESSION_TITLE_TIMEOUT_MS = 30_000;

/**
 * Name a session from its opening turns. Runs a non-persisted helper query, so
 * nothing lands in the source session's JSONL and no fork is created: a
 * stopped session stays stopped. The helper only answers with text, so it gets
 * no built-in tools and no MCP servers: its prompt carries transcript text and
 * it runs outside any session sandbox. See topics/auto-session-title.md.
 */
export async function generateClaudeSideSessionTitle(
  host: ClaudeProviderHost,
  request: Extract<
    SummaryGenerationRequest,
    { purpose: "session-retitle"; strategy: "side-session" }
  >,
): Promise<string> {
  const excerpt = boundAutoTitleExcerpt(request.transcriptExcerpt);
  if (!excerpt) {
    throw new Error("No transcript excerpt to title");
  }
  const userPrompt = createAutoTitlePrompt({
    transcriptExcerpt: excerpt,
    currentTitle: request.currentTitle,
    lengthTarget: request.lengthTarget,
    language: request.language,
  });
  const model =
    request.model === HELPER_SIDE_MODEL_CHEAPEST ? "haiku" : request.model;

  const abortController = new AbortController();
  const abortFromCaller = () => abortController.abort();
  if (request.signal?.aborted) {
    abortController.abort();
  } else {
    request.signal?.addEventListener("abort", abortFromCaller, { once: true });
  }
  const timeout = setTimeout(
    () => abortController.abort(),
    SIDE_SESSION_TITLE_TIMEOUT_MS,
  );
  timeout.unref?.();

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

  try {
    const sdkQuery = query({
      prompt: singlePrompt(),
      options: {
        ...DEFAULT_CLAUDE_PROVIDER_GENERATION_OPTIONS,
        cwd: homedir(),
        abortController,
        permissionMode: "default",
        persistSession: false,
        pathToClaudeCodeExecutable: resolveLocalClaudeCodeExecutable(),
        env: host.getEnv(model),
        ...host.getHelperToolOptions(model),
        tools: [],
        mcpServers: {},
        strictMcpConfig: true,
        model: host.modelForClaudeCode(model),
        maxTurns: 1,
        systemPrompt:
          "You name conversations. Reply with the title only, no preamble.",
      },
    });

    let text = "";
    for await (const message of sdkQuery as AsyncIterable<AgentSDKMessage>) {
      if (
        message.type === "assistant" &&
        typeof message.message?.content !== "undefined"
      ) {
        text += extractClaudeAssistantText(message.message.content);
      }
      if (message.type === "result") {
        break;
      }
    }
    const cleaned = text.trim();
    if (!cleaned) {
      throw new Error("Title generation returned empty text");
    }
    return cleaned;
  } finally {
    clearTimeout(timeout);
    abortController.abort();
    request.signal?.removeEventListener("abort", abortFromCaller);
  }
}
