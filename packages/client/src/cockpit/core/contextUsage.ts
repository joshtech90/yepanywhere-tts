import type { ContextUsage } from "@yep-anywhere/shared";

export interface CockpitContextUsageView {
  /** Null when YA's window is evidently too small for the tokens in use. */
  percent: number | null;
  used: string;
  compactUsed: string;
  compactWindow: string;
}

/**
 * Context use for the session header. YA sometimes assumes a 200k window for
 * a model that has more, which yields values above 100 %; then only the
 * token count is shown, never a percentage that cannot be right.
 */
export function cockpitContextUsage(
  usage: ContextUsage | undefined,
  locale: string,
): CockpitContextUsageView | null {
  if (!usage || !Number.isFinite(usage.inputTokens) || usage.inputTokens < 0) {
    return null;
  }
  const windowSize = usage.contextWindow;
  const windowKnown =
    typeof windowSize === "number" &&
    Number.isFinite(windowSize) &&
    windowSize > 0 &&
    windowSize >= usage.inputTokens;
  if (!windowKnown && usage.inputTokens === 0) return null;
  const percent =
    windowKnown &&
    Number.isFinite(usage.percentage) &&
    usage.percentage >= 0 &&
    usage.percentage <= 100
      ? Math.round(usage.percentage)
      : null;
  const compact = new Intl.NumberFormat(locale, {
    notation: "compact",
    maximumFractionDigits: 1,
  });
  return {
    percent,
    compactUsed: compact.format(usage.inputTokens),
    compactWindow: windowKnown ? compact.format(windowSize) : "?",
    used: usage.inputTokens.toLocaleString(locale),
  };
}
