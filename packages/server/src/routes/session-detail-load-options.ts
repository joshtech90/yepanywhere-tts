import type { GetSessionOptions } from "../sessions/types.js";

export const DEFAULT_SESSION_DETAIL_TAIL_COMPACTIONS = 2;

/** The reader options one session-detail request asks for. */
export function sessionDetailLoadOptions(request: {
  rewindRecords: GetSessionOptions["rewindRecords"];
  /**
   * Orphaned tool info: only for a session this server owned before and that
   * has no active process, whose tools might still be pending approval.
   */
  includeOrphans: boolean;
  processState?: string;
  fullHistory: boolean;
  overlayCursor: boolean;
  afterMessageId?: string;
  beforeMessageId?: string;
  providerAfterMessageId?: string;
  tailCompactions?: number;
  /** Absent when the request selects its tail by message instead. */
  tailTurns?: number;
}): GetSessionOptions {
  const { afterMessageId, beforeMessageId, tailTurns } = request;
  const tailCompactions =
    request.tailCompactions ?? DEFAULT_SESSION_DETAIL_TAIL_COMPACTIONS;
  const readsTail =
    !request.fullHistory &&
    ((!afterMessageId && request.tailCompactions !== undefined) ||
      Boolean(request.providerAfterMessageId));
  return {
    ...(request.rewindRecords?.length
      ? { rewindRecords: request.rewindRecords }
      : {}),
    includeOrphans: request.includeOrphans,
    ...(request.processState === "in-turn" ||
    request.processState === "waiting-input"
      ? { ownedTurnInProgress: true }
      : {}),
    // A catch-up from a durable overlay's ID: a provider that pages its own
    // log reads its newest window; others read as before.
    ...(!request.fullHistory && request.overlayCursor
      ? { boundedCatchUp: tailCompactions }
      : {}),
    ...(readsTail
      ? {
          tailCompactions,
          ...(tailTurns !== undefined ? { tailTurns } : {}),
          ...(!afterMessageId && beforeMessageId ? { beforeMessageId } : {}),
        }
      : {}),
  };
}
