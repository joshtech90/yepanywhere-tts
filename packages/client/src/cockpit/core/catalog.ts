import { projectDisplayName } from "@yep-anywhere/shared";
import { type CockpitSessionOutcome, cockpitSessionClosing } from "./outcome";
import type {
  ProjectCollectionRecord,
  ProviderRuntimeStatusRecord,
  SessionCollectionRecord,
} from "../../lib/clientSummaryCollections";
import { cockpitSessionTitle } from "./sessionTitle";

/**
 * A project's visible name. The server names a project after its folder, so
 * the file system root "/" arrived without one and showed as an empty row
 * (Joscha 01.12.2026); a nameless project falls back to its path.
 */
export function cockpitProjectName(
  name: string | undefined,
  path: string | undefined,
): string {
  const trimmed = name?.trim();
  if (trimmed) return trimmed;
  if (!path) return "";
  return path.split("/").filter(Boolean).pop()?.trim() || path;
}

/** Project ids are base64url-encoded project paths. */
export function cockpitProjectPathFromId(
  projectId: string,
): string | undefined {
  try {
    const base64 = projectId.replace(/-/g, "+").replace(/_/g, "/");
    return decodeURIComponent(
      Array.from(
        atob(base64),
        (char) => `%${char.charCodeAt(0).toString(16).padStart(2, "0")}`,
      ).join(""),
    );
  } catch {
    return undefined;
  }
}

export type CockpitSessionStatus =
  | "active"
  | "external"
  | "complete"
  | "approval"
  | "question"
  | "error"
  | "offline";

export interface CockpitCatalogSession {
  key: string;
  id: string;
  projectId: string | null;
  title: string;
  provider?: string;
  model?: string;
  lastActivityAt?: string;
  pinned: boolean;
  status: CockpitSessionStatus;
  /** Finished and not yet looked at (the server's read state). */
  unread?: boolean;
  /** The agent's last words, one line, for sessions that want attention. */
  preview?: string;
  /** How a finished turn ended, from the agent's "Next step" line. */
  outcome?: CockpitSessionOutcome;
  /** That line's request, shown instead of the preview when the user is needed. */
  nextStep?: string;
  /**
   * When someone last wrote into a working session, which is when its running
   * turn began. Taken from the server rather than the client's first sighting,
   * so a reload does not restart the clock.
   */
  activeSince?: string;
}

export interface CockpitCatalogProject {
  key: string;
  id: string | null;
  name: string;
  path: string;
  lastActivityAt?: string;
  sessions: CockpitCatalogSession[];
}

export interface CockpitCatalogView {
  sourceKey: string;
  projects: CockpitCatalogProject[];
  sessionCount: number;
}

export interface CreateCockpitCatalogInput {
  sourceKey: string;
  projects: readonly ProjectCollectionRecord[];
  sessions: readonly SessionCollectionRecord[];
  providerRuntimeBySessionId: ReadonlyMap<string, ProviderRuntimeStatusRecord>;
  connection: "online" | "offline" | "error";
  orderedSessionIds?: readonly string[];
  /** Clock for judging how fresh external activity is. */
  now?: number;
  /** Hidden (archived) sessions are left out unless a view asks for them. */
  archived?: "exclude" | "only";
}

/**
 * An idle terminal keeps rewriting bookkeeping lines, which YA reports as
 * external ownership. The list has no transcript, so it only trusts that
 * signal while real content (a timestamped message) is this recent.
 */
export const COCKPIT_EXTERNAL_FRESH_MS = 2 * 60 * 1000;

function timestamp(value: string | undefined): number {
  if (!value) return Number.NEGATIVE_INFINITY;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

function sessionActivityAt(
  session: SessionCollectionRecord,
): string | undefined {
  return [session.lastHumanTurnAt, session.createdAt, session.updatedAt].reduce<
    string | undefined
  >(
    (latest, candidate) =>
      timestamp(candidate) > timestamp(latest) ? candidate : latest,
    undefined,
  );
}

function deriveSessionStatus(
  session: SessionCollectionRecord,
  providerRuntime: ProviderRuntimeStatusRecord | undefined,
  connection: CreateCockpitCatalogInput["connection"],
  now: number,
): CockpitSessionStatus {
  if (connection === "offline") return "offline";
  if (connection === "error" || providerRuntime?.status.kind === "terminal") {
    return "error";
  }
  if (session.pendingInputType === "tool-approval") return "approval";
  if (
    session.pendingInputType === "user-question" ||
    session.activity === "waiting-input"
  ) {
    return "question";
  }
  if (
    providerRuntime?.status.kind === "retrying" ||
    session.activity === "in-turn"
  ) {
    return "active";
  }
  if (
    session.ownership?.owner === "external" &&
    (session.ownership.working === true ||
      now - timestamp(session.updatedAt) < COCKPIT_EXTERNAL_FRESH_MS)
  ) {
    return "external";
  }
  // Codex asks these while its turn keeps running, so a working session
  // stays green (Joscha 29.10.2026). A question waits only until the user
  // writes again; the summary keeps it listed for many turns otherwise.
  if (session.asyncQuestions?.questions.some(({ age }) => age === 0)) {
    return "question";
  }
  return "complete";
}

/** Longest preview the list carries; rows cut it further with an ellipsis. */
const PREVIEW_MAX_CHARS = 160;

function previewLine(text: string | undefined): string | undefined {
  const line = text?.replace(/\s+/g, " ").trim();
  if (!line) return undefined;
  return line.length > PREVIEW_MAX_CHARS
    ? `${line.slice(0, PREVIEW_MAX_CHARS - 1)}…`
    : line;
}

function closingFields(
  text: string | undefined,
): Pick<CockpitCatalogSession, "outcome" | "nextStep"> {
  const closing = cockpitSessionClosing(text);
  return closing
    ? { outcome: closing.outcome, nextStep: previewLine(closing.nextStep) }
    : {};
}

function compareSessions(
  left: CockpitCatalogSession,
  right: CockpitCatalogSession,
  orderBySessionId: ReadonlyMap<string, number>,
): number {
  if (left.pinned !== right.pinned) return left.pinned ? -1 : 1;
  const leftRank = orderBySessionId.get(left.id);
  const rightRank = orderBySessionId.get(right.id);
  if (leftRank !== undefined || rightRank !== undefined) {
    const rank =
      (leftRank ?? Number.POSITIVE_INFINITY) -
      (rightRank ?? Number.POSITIVE_INFINITY);
    if (rank !== 0) return rank;
  }
  const activity =
    timestamp(right.lastActivityAt) - timestamp(left.lastActivityAt);
  if (activity !== 0) return activity;
  const title = left.title.localeCompare(right.title);
  return title !== 0 ? title : left.key.localeCompare(right.key);
}

function compareProjects(
  left: CockpitCatalogProject,
  right: CockpitCatalogProject,
  orderBySessionId: ReadonlyMap<string, number>,
): number {
  const projectRank = (project: CockpitCatalogProject) =>
    project.sessions.reduce(
      (rank, session) =>
        Math.min(
          rank,
          orderBySessionId.get(session.id) ?? Number.POSITIVE_INFINITY,
        ),
      Number.POSITIVE_INFINITY,
    );
  const leftRank = projectRank(left);
  const rightRank = projectRank(right);
  if (leftRank !== rightRank) return leftRank - rightRank;
  const activity =
    timestamp(right.lastActivityAt) - timestamp(left.lastActivityAt);
  if (activity !== 0) return activity;
  const name = left.name.localeCompare(right.name);
  return name !== 0 ? name : left.key.localeCompare(right.key);
}

function projectKey(sourceKey: string, projectId: string | null): string {
  return `${sourceKey}\0project\0${projectId ?? "unassigned"}`;
}

function sessionKey(sourceKey: string, sessionId: string): string {
  return `${sourceKey}\0session\0${sessionId}`;
}

export function createCockpitCatalog({
  sourceKey,
  projects,
  sessions,
  providerRuntimeBySessionId,
  connection,
  orderedSessionIds = [],
  now = Date.now(),
  archived = "exclude",
}: CreateCockpitCatalogInput): CockpitCatalogView {
  const groups = new Map<string | null, CockpitCatalogProject>();
  const orderBySessionId = new Map(
    orderedSessionIds.map((sessionId, index) => [sessionId, index] as const),
  );

  for (const project of projects) {
    groups.set(project.id, {
      key: projectKey(sourceKey, project.id),
      id: project.id,
      name: cockpitProjectName(projectDisplayName(project), project.path),
      path: project.path,
      sessions: [],
    });
  }

  for (const session of sessions) {
    // An archived session stays in the loaded page until it is refetched.
    if ((session.isArchived === true) !== (archived === "only")) continue;
    const projectId = session.projectId ?? null;
    let group = groups.get(projectId);
    if (!group) {
      group = {
        key: projectKey(sourceKey, projectId),
        id: projectId,
        name: cockpitProjectName(
          session.projectName,
          projectId ? cockpitProjectPathFromId(projectId) : undefined,
        ),
        path: "",
        sessions: [],
      };
      groups.set(projectId, group);
    }

    const lastActivityAt = sessionActivityAt(session);
    const status = deriveSessionStatus(
      session,
      providerRuntimeBySessionId.get(session.id),
      connection,
      now,
    );
    group.sessions.push({
      key: sessionKey(sourceKey, session.id),
      id: session.id,
      projectId,
      title: cockpitSessionTitle(session),
      provider: session.provider,
      model: session.model,
      lastActivityAt,
      pinned: session.isStarred === true,
      status,
      // Another program's session cannot be marked read here (the read hook
      // skips it) and its bookkeeping keeps touching it; it would never leave.
      unread:
        status === "complete" &&
        session.hasUnread === true &&
        session.ownership?.owner !== "external",
      preview: previewLine(session.lastAgentText),
      ...(status === "complete" ? closingFields(session.lastAgentText) : {}),
      ...((status === "active" || status === "external") &&
      session.lastHumanTurnAt
        ? { activeSince: session.lastHumanTurnAt }
        : {}),
    });
  }

  const orderedProjects = [...groups.values()].map((project) => {
    project.sessions.sort((left, right) =>
      compareSessions(left, right, orderBySessionId),
    );
    return {
      ...project,
      lastActivityAt: project.sessions.reduce<string | undefined>(
        (latest, session) =>
          timestamp(session.lastActivityAt) > timestamp(latest)
            ? session.lastActivityAt
            : latest,
        undefined,
      ),
    };
  });
  orderedProjects.sort((left, right) =>
    compareProjects(left, right, orderBySessionId),
  );

  return {
    sourceKey,
    projects: orderedProjects,
    sessionCount: sessions.filter(
      (session) => (session.isArchived === true) === (archived === "only"),
    ).length,
  };
}

function normalized(value: string | undefined): string {
  return value?.trim().toLocaleLowerCase() ?? "";
}

function sessionMatches(
  session: CockpitCatalogSession,
  needle: string,
): boolean {
  return [session.title, session.provider, session.model].some((value) =>
    normalized(value).includes(needle),
  );
}

export function filterCockpitCatalog(
  catalog: CockpitCatalogView,
  query: string,
  options: { pinnedOnly?: boolean } = {},
): CockpitCatalogView {
  const needle = normalized(query);
  if (!needle && !options.pinnedOnly) return catalog;

  const projects = catalog.projects.flatMap((project) => {
    const projectMatches = [project.name, project.path].some((value) =>
      normalized(value).includes(needle),
    );
    const sessions = project.sessions.filter(
      (session) =>
        (!options.pinnedOnly || session.pinned) &&
        (!needle || projectMatches || sessionMatches(session, needle)),
    );
    return sessions.length > 0 || (projectMatches && !options.pinnedOnly)
      ? [{ ...project, sessions }]
      : [];
  });

  return {
    ...catalog,
    projects,
    sessionCount: projects.reduce(
      (count, project) => count + project.sessions.length,
      0,
    ),
  };
}
