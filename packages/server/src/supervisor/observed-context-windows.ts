import type { ObservedContextWindow, SDKMessage } from "../sdk/types.js";

/**
 * The context windows a turn's result establishes, and the one that applies to
 * the session itself.
 *
 * Without an effective window, every `modelUsage` entry is an observation and
 * the session keeps the largest seen. With one, it is the only observation: the
 * full windows beside it (the main model's own, or a side model's such as the
 * Haiku that writes titles) are not what a session on those models would get.
 * An unknown effective window (null) observes nothing, for the same reason.
 */
export function observedContextWindows(
  message: Pick<SDKMessage, "modelUsage" | "effectiveContextWindow">,
  previous: number | undefined,
): { session: number | undefined; models: ObservedContextWindow[] } {
  const effective = message.effectiveContextWindow;
  if (effective) {
    return { session: effective.contextWindow, models: [effective] };
  }
  if (effective === null) return { session: previous, models: [] };
  const usage = (message.modelUsage ?? {}) as Record<
    string,
    { contextWindow?: number }
  >;
  const models = Object.entries(usage).flatMap(([model, { contextWindow }]) =>
    contextWindow && contextWindow > 0 ? [{ model, contextWindow }] : [],
  );
  const largest = Math.max(
    previous ?? 0,
    ...models.map((entry) => entry.contextWindow),
  );
  return { session: largest || undefined, models };
}
