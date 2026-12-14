import { useEffect, useMemo, useRef } from "react";
import { setSessionUnread } from "../lib/sessionReadActions";
import type { CockpitCatalogView } from "./core/catalog";

/**
 * Opening a session reads it at once, like opening a mail (Joscha
 * 14.12.2026). The engagement tracker waits for the whole transcript and an
 * interaction, so "Braucht dich" stayed up after the click. Only the open
 * counts: a turn that finishes later while the session stays on screen is left
 * to that tracker.
 */
export function useCockpitReadOnOpen(
  catalog: CockpitCatalogView,
  sessionId: string | undefined,
): void {
  const handledRef = useRef<string | undefined>(undefined);
  const opened = useMemo(
    () =>
      sessionId
        ? catalog.projects
            .flatMap((project) => project.sessions)
            .find((session) => session.id === sessionId)
        : undefined,
    [catalog, sessionId],
  );
  const listed = opened !== undefined;
  const unread = opened?.unread === true;
  useEffect(() => {
    if (!sessionId) handledRef.current = undefined;
    if (!sessionId || !listed || handledRef.current === sessionId) return;
    handledRef.current = sessionId;
    if (unread) void setSessionUnread(sessionId, false).catch(() => {});
  }, [sessionId, listed, unread]);
}
