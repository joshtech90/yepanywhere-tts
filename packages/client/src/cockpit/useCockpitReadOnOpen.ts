import { useEffect, useRef } from "react";
import { useSessionCollectionRecord } from "../lib/clientSummaryStore";
import { setSessionUnread } from "../lib/sessionReadActions";

/**
 * Opening a session reads it at once, like opening a mail (Joscha
 * 14.12.2026). The engagement tracker waits for the whole transcript and an
 * interaction, so "Braucht dich" stayed up after the click. Only the open
 * counts, so this follows the route and nothing else: a turn that finishes
 * later while the session stays on screen is left to that tracker. A session
 * whose record is not loaded yet (archived, beyond the list's page, reload) is
 * marked anyway; only one known to be read is skipped, and one another program
 * owns, which the Cockpit never marks read (see useCockpitSessionRead).
 */
export function useCockpitReadOnOpen(sessionId: string | undefined): void {
  const record = useSessionCollectionRecord(sessionId);
  const skip =
    record?.hasUnread === false || record?.ownership?.owner === "external";
  const skipRef = useRef(skip);
  useEffect(() => {
    skipRef.current = skip;
  });
  useEffect(() => {
    if (!sessionId || skipRef.current) return;
    void setSessionUnread(sessionId, false).catch(() => {});
  }, [sessionId]);
}
