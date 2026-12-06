import { useCallback, useState } from "react";
import { api } from "../api/client";

/**
 * The per-session "own model only" switch. The saved value comes with the
 * session detail; a toggle shows once the server has stored it, so the sign
 * never claims a state the next turn would not get. While on, the server adds
 * a hidden note to every turn it delivers (shared/own-model-only.ts).
 */
export function useCockpitOwnModelOnly(
  sessionId: string,
  saved: boolean | undefined,
): { enabled: boolean; failed: boolean; toggle: () => void } {
  const [stored, setStored] = useState<{ id: string; on: boolean } | null>(
    null,
  );
  const [failedId, setFailedId] = useState<string | null>(null);
  // Fresh session metadata (another tab, a reload) wins over our last write.
  const [seenSaved, setSeenSaved] = useState(saved);
  if (seenSaved !== saved) {
    setSeenSaved(saved);
    setStored(null);
  }
  const enabled = stored?.id === sessionId ? stored.on : saved === true;

  const toggle = useCallback(() => {
    const next = !enabled;
    setFailedId(null);
    api.updateSessionMetadata(sessionId, { ownModelOnly: next }).then(
      () => setStored({ id: sessionId, on: next }),
      () => setFailedId(sessionId),
    );
  }, [enabled, sessionId]);

  return { enabled, failed: failedId === sessionId, toggle };
}
