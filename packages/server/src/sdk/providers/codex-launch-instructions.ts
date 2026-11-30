import {
  COCKPIT_VISUALIZATION_DISABLED,
  splitCockpitVisualizationHint,
} from "@yep-anywhere/shared/agent-context";
import type { SDKMessage } from "../types.js";
import { withCodexTimeout } from "./codex-session-state.js";
import { log } from "./codex-log.js";
import type { CodexAppServerClient } from "./codex-app-server-client.js";
import type {
  ThreadResumeParams,
  ThreadStartParams,
} from "./codex-protocol/index.js";
import { readBootInstructionText } from "./boot-instructions.js";
import type { StartSessionOptions } from "./types.js";

const OPTIONAL_VISUALIZATION_RPC_MS = 2000;

export class CockpitVisualizationOptOutError extends Error {
  constructor(cause: unknown) {
    super(
      "Codex could not apply the disabled Cockpit visualization setting. Retry resuming this session.",
      { cause },
    );
  }
}

function requiredInstructions(options: StartSessionOptions): string {
  return [options.agentApiInstructions, options.machineControlInstructions]
    .filter(Boolean)
    .join("\n\n");
}

function visualizationHint(options: StartSessionOptions): string | undefined {
  if (options.sessionSandbox?.instructions?.startFromDefault === false) return;
  return splitCockpitVisualizationHint(options.globalInstructions).hint;
}

export function needsCockpitVisualizationOptOut(
  options: StartSessionOptions,
): boolean {
  return Boolean(
    options.resumeSessionId &&
      visualizationHint(options) === COCKPIT_VISUALIZATION_DISABLED,
  );
}

/**
 * Preserve operator and sandbox instructions when adding YA's own fragment.
 * A session's boot instructions take the place of the operator's configured
 * developer instructions.
 */
export async function configureCodexLaunchInstructions(
  client: CodexAppServerClient,
  options: StartSessionOptions,
  start: ThreadStartParams,
  resume: ThreadResumeParams,
): Promise<void> {
  const required = requiredInstructions(options);
  const hint = visualizationHint(options);
  const fragment = [required, hint].filter(Boolean).join("\n\n");
  const boot = options.bootInstructions
    ? readBootInstructionText(options.bootInstructions.source)
    : undefined;
  if (!fragment && boot === undefined) return;
  let configured: unknown = boot;
  if (boot === undefined) {
    const result = await client
      .request<{
        config: { developer_instructions?: unknown };
      }>(
        "config/read",
        { cwd: options.cwd, includeLayers: false },
        required
          ? undefined
          : AbortSignal.timeout(OPTIONAL_VISUALIZATION_RPC_MS),
      )
      .catch((error) => {
        if (required) throw error;
        log.warn(
          {},
          "Codex could not configure the optional Cockpit visualization directive",
        );
      });
    if (!result) return;
    configured = result.config?.developer_instructions;
  }
  const instructions = [
    typeof configured === "string" ? configured : undefined,
    start.developerInstructions,
    fragment,
  ]
    .filter(Boolean)
    .join("\n\n");
  start.developerInstructions = instructions;
  resume.developerInstructions = instructions;
}

/** Resume overrides alone do not replace already-materialized model history. */
export async function injectResumedCodexLaunchInstructions(
  client: CodexAppServerClient,
  options: StartSessionOptions,
  threadId: string,
): Promise<void> {
  const required = requiredInstructions(options);
  const hint = visualizationHint(options);
  const fragment = [required, hint].filter(Boolean).join("\n\n");
  if (!fragment || !options.resumeSessionId) return;
  await client
    .request(
      "thread/inject_items",
      {
        threadId,
        items: [
          {
            type: "message",
            role: "developer",
            content: [{ type: "input_text", text: fragment }],
          },
        ],
      },
      required ? undefined : AbortSignal.timeout(OPTIONAL_VISUALIZATION_RPC_MS),
    )
    .catch((error) => {
      if (hint === COCKPIT_VISUALIZATION_DISABLED)
        throw new CockpitVisualizationOptOutError(error);
      if (required) throw error;
      log.warn(
        { threadId },
        "Codex could not refresh the optional Cockpit visualization directive on resume",
      );
    });
}

export async function prefetchCodexStartup(
  iterator: AsyncIterableIterator<SDKMessage>,
): Promise<SDKMessage> {
  // The private host must enforce opt-out before publishing its worker or
  // consuming the first user message.
  const first = await withCodexTimeout(
    iterator.next(),
    20_000,
    "Codex applying Cockpit visualization opt-out",
  );
  if (first.done) throw new Error("Codex stopped before reporting startup");
  if (first.value.type === "error") throw new Error(String(first.value.error));
  return first.value;
}

export async function* replayCodexStartup(
  first: SDKMessage,
  iterator: AsyncIterableIterator<SDKMessage>,
): AsyncIterableIterator<SDKMessage> {
  try {
    yield first;
    yield* iterator;
  } finally {
    await iterator.return?.();
  }
}
