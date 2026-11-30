import {
  type CodexSessionEntry,
  getModelContextWindow,
} from "@yep-anywhere/shared";
import type { ContextUsage } from "../supervisor/types.js";

/** The latest-turn context meter a Codex summary reports. */
export interface CodexSummaryContextCandidate {
  inputTokens: number;
  contextWindow?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
}

type CodexTokenCountInfo = Extract<
  Extract<CodexSessionEntry, { type: "event_msg" }>["payload"],
  { type: "token_count" }
>["info"];

export function codexSummaryContextCandidateFromTokenCount(
  info: CodexTokenCountInfo,
): CodexSummaryContextCandidate | undefined {
  const usage = info?.last_token_usage;
  const inputTokens = (usage ?? info?.total_token_usage)?.input_tokens ?? 0;
  if (inputTokens <= 0) {
    return undefined;
  }

  return {
    inputTokens,
    ...(info?.model_context_window && info.model_context_window > 0
      ? { contextWindow: info.model_context_window }
      : {}),
    ...(usage?.output_tokens !== undefined && usage.output_tokens > 0
      ? { outputTokens: usage.output_tokens }
      : {}),
    ...(usage?.cached_input_tokens !== undefined &&
    usage.cached_input_tokens > 0
      ? { cacheReadTokens: usage.cached_input_tokens }
      : {}),
  };
}

export function codexContextUsageFromCandidate(
  candidate: CodexSummaryContextCandidate | undefined,
  model: string | undefined,
  provider: "codex" | "codex-oss",
): ContextUsage | undefined {
  if (!candidate) {
    return undefined;
  }

  const contextWindow =
    candidate.contextWindow ?? getModelContextWindow(model, provider);
  const percentage = Math.min(
    100,
    Math.round((candidate.inputTokens / contextWindow) * 100),
  );
  return {
    inputTokens: candidate.inputTokens,
    percentage,
    contextWindow,
    ...(candidate.outputTokens !== undefined && candidate.outputTokens > 0
      ? { outputTokens: candidate.outputTokens }
      : {}),
    ...(candidate.cacheReadTokens !== undefined && candidate.cacheReadTokens > 0
      ? { cacheReadTokens: candidate.cacheReadTokens }
      : {}),
  };
}

/**
 * Extract context usage from token_count events.
 *
 * @param entries - Codex session entries
 * @param model - Model ID for determining context window size (fallback)
 * @param provider - Provider for model-less context-window fallback
 */
export function extractCodexContextUsage(
  entries: CodexSessionEntry[],
  model: string | undefined,
  provider: "codex" | "codex-oss",
): ContextUsage | undefined {
  // Find last token_count event
  for (let i = entries.length - 1; i >= 0; i--) {
    const entry = entries[i];
    if (
      entry &&
      entry.type === "event_msg" &&
      entry.payload.type === "token_count"
    ) {
      const candidate = codexSummaryContextCandidateFromTokenCount(
        entry.payload.info,
      );
      if (candidate) {
        return codexContextUsageFromCandidate(candidate, model, provider);
      }
    }
  }

  return undefined;
}
