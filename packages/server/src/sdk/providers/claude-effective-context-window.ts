import { getLogger } from "../../logging/logger.js";
import type { SDKMessage } from "../types.js";
import type { ClaudeContextUsageResponse } from "./claude-context-breakdown.js";

const READ_TIMEOUT_MS = 1_000;

/**
 * Claude Code can compact far below the model's own window: a server-side
 * setting, `autoCompactWindow` or an environment override lowers the window it
 * works with (400k instead of 1M), while a result's `modelUsage` keeps naming
 * the full one. Only the context-usage control call knows the lowered value.
 *
 * Each result is asked for its own window, so the answer belongs to the model
 * that just ran. The call is local to the CLI and takes milliseconds; the
 * deadline keeps a silent CLI from holding the end of the turn.
 *
 * A fresh CLI can still report the full window during its first turn, before
 * the server-side setting applies. That answer, like a failed call, marks the
 * window as unknown (`null`) instead of replacing an earlier good observation.
 */
export class ClaudeEffectiveContextWindow {
  private settled = false;

  constructor(
    private readonly read: () => Promise<
      Pick<ClaudeContextUsageResponse, "model" | "rawMaxTokens">
    >,
    private readonly timeoutMs = READ_TIMEOUT_MS,
  ) {}

  async attachTo(result: SDKMessage): Promise<void> {
    const firstResult = !this.settled;
    this.settled = true;
    result.effectiveContextWindow = null;
    let timer: NodeJS.Timeout | undefined;
    try {
      const { model, rawMaxTokens } = await Promise.race([
        this.read(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new Error("Claude did not answer in time")),
            this.timeoutMs,
          );
        }),
      ]);
      const full = (
        result.modelUsage as
          | Record<string, { contextWindow?: number }>
          | undefined
      )?.[model]?.contextWindow;
      const lowered = full !== undefined && rawMaxTokens < full;
      if (rawMaxTokens > 0 && (lowered || !firstResult)) {
        result.effectiveContextWindow = { model, contextWindow: rawMaxTokens };
      }
    } catch (error) {
      getLogger().debug(
        {
          event: "claude_effective_context_window_unavailable",
          error: error instanceof Error ? error.message : String(error),
        },
        "Claude's effective context window is unavailable for this turn",
      );
    } finally {
      clearTimeout(timer);
    }
  }
}
