import { useEffect } from "react";
import { api } from "../api/client";
import type { CockpitFavoriteSession } from "./core/catalogSections";

/** Sessions asked once per page load; the answer lands in the session store. */
const requested = new Set<string>();

/**
 * The compact session list carries no agent text, so the "Jetzt" rows that
 * show the agent's last words ask for it once, the way a hover card does.
 * The server answers through the session stream, which fills the row.
 */
export function useCockpitNowPreviews(rows: CockpitFavoriteSession[]): void {
  useEffect(() => {
    for (const { session } of rows) {
      if (session.preview || !session.projectId) continue;
      if (session.status === "external" || requested.has(session.key)) continue;
      requested.add(session.key);
      void api
        .refreshSessionPreview(session.projectId, session.id)
        .catch(() => {});
    }
  }, [rows]);
}
