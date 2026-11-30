import {
  EFFORT_LEVEL_ORDER,
  isEffortLevel,
  type EffortLevel,
} from "@yep-anywhere/shared";

interface GatewayCatalogEffortRow {
  capabilities?: { supports?: { reasoning_effort?: unknown } };
  supported_reasoning_levels?: unknown;
  thinking_levels?: unknown;
}

/** The first catalog field with a recognized reasoning capability. */
export function advertisedGatewayEffort(
  row: GatewayCatalogEffortRow | null | undefined,
): {
  levels: EffortLevel[];
  noThinking: boolean;
} {
  for (const values of [
    row?.capabilities?.supports?.reasoning_effort,
    row?.supported_reasoning_levels,
    row?.thinking_levels,
  ]) {
    if (!Array.isArray(values)) continue;
    const levels = new Set<EffortLevel>();
    let noThinking = false;
    for (const value of values) {
      const record = value as {
        effort?: unknown;
        reasoningEffort?: unknown;
      } | null;
      const raw =
        typeof value === "string"
          ? value
          : (record?.effort ?? record?.reasoningEffort);
      if (typeof raw !== "string") continue;
      const level = raw.trim().toLowerCase();
      if (level === "none") noThinking = true;
      if (isEffortLevel(level)) levels.add(level);
    }
    if (levels.size || noThinking) {
      return {
        levels: EFFORT_LEVEL_ORDER.filter((level) => levels.has(level)),
        noThinking,
      };
    }
  }
  return { levels: [], noThinking: false };
}
