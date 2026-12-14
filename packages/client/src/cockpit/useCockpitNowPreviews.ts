import { useEffect } from "react";
import { api } from "../api/client";
import type { CockpitFavoriteSession } from "./core/catalogSections";

/**
 * The activity each session was last asked at, per page load; the answer
 * lands in the session store.
 */
const requested = new Map<string, string | undefined>();

/**
 * The compact session list carries no agent text, so the rows whose closing
 * line decides their status ask for it, the way a hover card does. The server
 * answers through the session stream, which fills the row. Every row is asked
 * once per turn, even when it already shows older text: a Codex row otherwise
 * kept the previous turn's "Next step" and read as needing the user
 * (14.12.2026), and a Claude row misses its live text across a reconnect. A
 * failed request is asked again with the next list update.
 */
export function useCockpitNowPreviews(rows: CockpitFavoriteSession[]): void {
  useEffect(() => {
    for (const { session } of rows) {
      if (!session.projectId || session.status === "external") continue;
      const { key } = session;
      const stamp = session.lastActivityAt;
      if (requested.has(key) && requested.get(key) === stamp) continue;
      requested.set(key, stamp);
      void api
        .refreshSessionPreview(session.projectId, session.id)
        .catch(() => {
          if (requested.get(key) === stamp) requested.delete(key);
        });
    }
  }, [rows]);
}
