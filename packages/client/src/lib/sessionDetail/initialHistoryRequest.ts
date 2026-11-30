import type { GetSessionInput } from "../sourceRuntime";

export const INITIAL_HISTORY_FULL_REASON = "browser initial history preference";

export function buildInitialHistoryRequest(options: {
  projectId: string;
  sessionId: string;
  compactBoundaries: number | null;
  afterMessageId?: string;
  tailTurns?: number;
  tailFrom?: string;
}): GetSessionInput {
  const {
    projectId,
    sessionId,
    compactBoundaries,
    afterMessageId,
    tailTurns,
    tailFrom,
  } = options;
  if (compactBoundaries === null) {
    return {
      projectId,
      sessionId,
      fullHistory: true,
      fullHistoryReason: INITIAL_HISTORY_FULL_REASON,
      ...(tailTurns !== undefined ? { tailTurns } : {}),
      ...(tailFrom ? { tailFrom } : {}),
    };
  }
  return {
    projectId,
    sessionId,
    tailCompactions: compactBoundaries,
    ...(afterMessageId ? { afterMessageId } : {}),
    ...(tailTurns !== undefined ? { tailTurns } : {}),
    ...(tailFrom ? { tailFrom } : {}),
  };
}
