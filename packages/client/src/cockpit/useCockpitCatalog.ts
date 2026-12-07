import { useMemo } from "react";
import { useCurrentSourceRuntime } from "../contexts/SourceRuntimeContext";
import { useActingPrincipal } from "../hooks/useActingPrincipal";
import { useGlobalSessionsFeed } from "../hooks/useGlobalSessionsFeed";
import { useProjects } from "../hooks/useProjects";
import { useSidebarSessionOrder } from "../hooks/useSidebarSessionOrder";
import {
  useClientSummaryState,
  useSessionCollectionQueryRecords,
} from "../lib/clientSummaryStore";
import type { CockpitShellState } from "./core/shellState";
import {
  COCKPIT_EXTERNAL_FRESH_MS,
  createCockpitCatalog,
  type CockpitCatalogView,
} from "./core/catalog";
import { useCockpitActivityClock } from "./useCockpitActivityClock";
import {
  useCockpitOrganization,
  type CockpitOrganizationController,
} from "./useCockpitOrganization";

export interface CockpitCatalogData {
  catalog: CockpitCatalogView;
  error: Error | null;
  loading: boolean;
  hasMore: boolean;
  loadMore: () => Promise<void>;
  organization: CockpitOrganizationController;
}

/** The server's page maximum; nobody pins more sessions than this. */
const STARRED_SESSIONS_LIMIT = 500;

function connectionKind(
  shellKind: CockpitShellState["kind"],
): "online" | "offline" | "error" {
  if (shellKind === "offline") return "offline";
  if (shellKind === "error") return "error";
  return "online";
}

/**
 * Cockpit composition boundary for project/session navigation. Existing feed
 * hooks fill the source summary store; the Cockpit only projects those compact
 * records and never asks for transcript detail to draw its catalog.
 */
export function useCockpitCatalog(
  shellKind: CockpitShellState["kind"],
): CockpitCatalogData {
  const runtime = useCurrentSourceRuntime();
  const organization = useCockpitOrganization();
  const projectsFeed = useProjects();
  const sessionsFeed = useGlobalSessionsFeed({
    limit: 100,
    includeStats: false,
  });
  // Pinned sessions stay pinned however old they are, so they need their own
  // feed: the recent page above holds only the newest sessions, and a pin last
  // touched before that window silently dropped out of the sidebar.
  const starredFeed = useGlobalSessionsFeed({
    starred: true,
    limit: STARRED_SESSIONS_LIMIT,
    includeStats: false,
  });
  const sessions = useSessionCollectionQueryRecords(sessionsFeed.query);
  const starredRecords = useSessionCollectionQueryRecords(starredFeed.query);
  const starredSessions = useMemo(() => {
    // Both feeds read the same entity store, so one id is one record.
    const byId = new Map<string, (typeof sessions)[number]>();
    for (const session of [...starredRecords, ...sessions]) {
      byId.set(session.id, session);
    }
    return [...byId.values()].filter(
      (session) => session.isStarred === true && session.isArchived !== true,
    );
  }, [sessions, starredRecords]);
  // The superuser's Cockpit leaves out limited users' sessions: they file
  // under their creator and the Cockpit draws no creator sections. A limited
  // user sees only their own sessions anyway, so nothing is grouped there.
  const { principal, resolved } = useActingPrincipal();
  const hideOtherUsers = resolved && principal.username === null;
  const ordered = useSidebarSessionOrder(
    sessions,
    starredSessions,
    undefined,
    hideOtherUsers,
  );
  const orderedSessions = useMemo(
    () => [
      ...(hideOtherUsers
        ? ordered.starred.filter((session) => !session.createdByUser)
        : ordered.starred),
      ...ordered.recent,
      ...ordered.older,
    ],
    [hideOtherUsers, ordered.starred, ordered.recent, ordered.older],
  );
  const summaryState = useClientSummaryState();
  const now = useCockpitActivityClock((current) => {
    let next: number | undefined;
    for (const session of orderedSessions) {
      if (
        session.ownership?.owner !== "external" ||
        session.ownership.working === true ||
        !session.updatedAt
      )
        continue;
      const expiry = Date.parse(session.updatedAt) + COCKPIT_EXTERNAL_FRESH_MS;
      if (expiry > current && (next === undefined || expiry < next))
        next = expiry;
    }
    return next;
  });
  const catalog = useMemo(
    () =>
      createCockpitCatalog({
        sourceKey: runtime.sourceKey,
        projects: projectsFeed.projects,
        sessions: orderedSessions,
        orderedSessionIds: orderedSessions.map((session) => session.id),
        providerRuntimeBySessionId: summaryState.providerRuntime.bySessionId,
        connection: connectionKind(shellKind),
        now,
      }),
    [
      now,
      runtime.sourceKey,
      projectsFeed.projects,
      orderedSessions,
      summaryState.providerRuntime.bySessionId,
      shellKind,
    ],
  );

  return {
    catalog,
    error: projectsFeed.error ?? sessionsFeed.error ?? starredFeed.error,
    loading: projectsFeed.loading || sessionsFeed.loading,
    hasMore: sessionsFeed.hasMore,
    loadMore: sessionsFeed.loadMore,
    organization,
  };
}
