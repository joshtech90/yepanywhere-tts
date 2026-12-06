import { useEffect } from "react";
import { api } from "../api/client";
import type { CockpitFavoriteSession } from "./core/catalogSections";

/**
 * The activity each session was last asked at, per page load; the answer
 * lands in the session store.
 */
const requested = new Map<string, string | undefined>();

/**
 * The compact session list carries no agent text, so the "Jetzt" rows that
 * show the agent's last words ask for it, the way a hover card does. The
 * server answers through the session stream, which fills the row. A row asked
 * once is asked again after a new turn: providers other than Claude send no
 * fresh text on their own, and the closing line decides where the row sorts.
 */
export function useCockpitNowPreviews(rows: CockpitFavoriteSession[]): void {
  useEffect(() => {
    for (const { session } of rows) {
      if (!session.projectId || session.status === "external") continue;
      const stamp = session.lastActivityAt;
      const asked = requested.has(session.key);
      if (asked ? requested.get(session.key) === stamp : session.preview) {
        continue;
      }
      requested.set(session.key, stamp);
      void api
        .refreshSessionPreview(session.projectId, session.id)
        .catch(() => {});
    }
  }, [rows]);
}
