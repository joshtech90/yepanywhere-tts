import { useMemo } from "react";
import { useEngagementTracking } from "../hooks/useEngagementTracking";
import type { CockpitSessionDetailData } from "./useCockpitSessionDetail";

/**
 * Marks the open session as read the way the classic session page does: only
 * while the window has focus and the user interacts, and never for a session
 * another program owns. Without it the Cockpit's "finished, unread" mark would
 * stay on sessions the user already read.
 */
export function useCockpitSessionRead(
  detail: Pick<
    CockpitSessionDetailData,
    "composer" | "lastStreamActivityAt" | "session" | "status"
  >,
): void {
  const session = detail.session;
  const updatedAt = session?.updatedAt ?? null;
  const streamAt = detail.lastStreamActivityAt ?? null;
  const activityAt = useMemo(() => {
    if (!updatedAt) return streamAt;
    if (!streamAt) return updatedAt;
    return updatedAt > streamAt ? updatedAt : streamAt;
  }, [updatedAt, streamAt]);
  useEngagementTracking({
    sessionId: detail.composer.actualSessionId ?? session?.id ?? "",
    activityAt,
    updatedAt,
    lastSeenAt: session?.lastSeenAt,
    hasUnread: session?.hasUnread,
    enabled: Boolean(session?.id) && detail.status.owner !== "external",
  });
}
