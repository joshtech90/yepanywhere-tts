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
 * answers through the session stream, which fills the row. Claude rows carry
 * fresh text on their own; every other provider's row is asked once per turn,
 * even when it already shows older text (a Codex row otherwise kept the
 * previous turn's "Next step" and read as needing the user, 14.12.2026).
 */
export function useCockpitNowPreviews(rows: CockpitFavoriteSession[]): void {
  useEffect(() => {
    for (const { session } of rows) {
      if (!session.projectId || session.status === "external") continue;
      if (session.provider === "claude" && session.preview) continue;
      const stamp = session.lastActivityAt;
      if (requested.has(session.key) && requested.get(session.key) === stamp) {
        continue;
      }
      requested.set(session.key, stamp);
      void api
        .refreshSessionPreview(session.projectId, session.id)
        .catch(() => {});
    }
  }, [rows]);
}
