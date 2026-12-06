import { useCallback, useState } from "react";
import { api } from "../api/client";

/**
 * The per-session "own model only" switch. The saved value comes with the
 * session detail; a toggle shows at once and falls back when saving fails.
 * While on, the server adds a hidden note to every turn it delivers
 * (shared/own-model-only.ts).
 */
export function useCockpitOwnModelOnly(
  sessionId: string,
  saved: boolean | undefined,
): { enabled: boolean; failed: boolean; toggle: () => void } {
  const [local, setLocal] = useState<{ id: string; on: boolean } | null>(null);
  const [failedId, setFailedId] = useState<string | null>(null);
  const enabled = local?.id === sessionId ? local.on : saved === true;

  const toggle = useCallback(() => {
    const next = !enabled;
    setLocal({ id: sessionId, on: next });
    setFailedId(null);
    api.updateSessionMetadata(sessionId, { ownModelOnly: next }).catch(() => {
      setLocal({ id: sessionId, on: !next });
      setFailedId(sessionId);
    });
  }, [enabled, sessionId]);

  return { enabled, failed: failedId === sessionId, toggle };
}
