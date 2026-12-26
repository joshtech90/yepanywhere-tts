import type { CockpitCatalogSession, CockpitCatalogView } from "./catalog";
import {
  type CockpitFavoriteSession,
  flattenCockpitCatalog,
} from "./catalogSections";

/**
 * The "Jetzt" overview: what waits for the user, what works, and what finished
 * since they last looked. Every block reads as a queue, the longest waiting
 * first, and "Next" walks the same order the screen shows.
 */
export interface CockpitNowView {
  waiting: CockpitFavoriteSession[];
  working: CockpitFavoriteSession[];
  fresh: CockpitFavoriteSession[];
  /** Finished, unread sessions beyond the block's limit. */
  freshHidden: number;
  /**
   * Rows whose agent text the overview needs: an unread session can only be
   * sorted into "done" or "needs you" once its closing line is known.
   */
  needText: CockpitFavoriteSession[];
}

/**
 * A session nobody opened stays unread for good; only the last day counts as
 * news, so the block shows what happened recently rather than a backlog.
 */
const COCKPIT_NOW_FRESH_WINDOW_MS = 24 * 60 * 60 * 1000;
export const COCKPIT_NOW_FRESH_LIMIT = 8;

function time(value: string | undefined): number {
  if (!value) return Number.POSITIVE_INFINITY;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Number.POSITIVE_INFINITY : parsed;
}

function oldestFirst(
  at: (session: CockpitCatalogSession) => string | undefined,
) {
  return (left: CockpitFavoriteSession, right: CockpitFavoriteSession) =>
    time(at(left.session)) - time(at(right.session)) ||
    left.session.key.localeCompare(right.session.key);
}

function isCockpitSessionWaiting(
  session: Pick<CockpitCatalogSession, "status">,
): boolean {
  return (
    session.status === "approval" ||
    session.status === "question" ||
    session.status === "error"
  );
}

/**
 * A finished turn whose closing line asks something of the user, or reports
 * that the job could not be done. Only unread ones: having read the line is
 * having seen the request, like an answered question.
 */
export function cockpitSessionAsksUser(
  session: Pick<CockpitCatalogSession, "unread" | "outcome">,
): boolean {
  return (
    session.unread === true &&
    (session.outcome === "needs-you" || session.outcome === "aborted")
  );
}

export function createCockpitNow(
  catalog: CockpitCatalogView,
  now: number = Date.now(),
): CockpitNowView {
  const waiting: CockpitFavoriteSession[] = [];
  const working: CockpitFavoriteSession[] = [];
  const fresh: CockpitFavoriteSession[] = [];
  for (const row of flattenCockpitCatalog(catalog)) {
    const { session } = row;
    const recent =
      now - time(session.lastActivityAt) < COCKPIT_NOW_FRESH_WINDOW_MS;
    // A failed turn waits like a question, but only while it is news; an old
    // failure would otherwise lead the queue for good.
    if (session.status === "error") {
      if (recent) waiting.push(row);
    } else if (isCockpitSessionWaiting(session)) waiting.push(row);
    else if (session.status === "active" || session.status === "external")
      working.push(row);
    else if (session.unread && recent) {
      if (cockpitSessionAsksUser(session)) waiting.push(row);
      else fresh.push(row);
    }
  }
  waiting.sort(oldestFirst((session) => session.lastActivityAt));
  working.sort(
    oldestFirst((session) => session.activeSince ?? session.lastActivityAt),
  );
  fresh.sort(oldestFirst((session) => session.lastActivityAt));
  return {
    waiting,
    working,
    fresh: fresh.slice(0, COCKPIT_NOW_FRESH_LIMIT),
    freshHidden: Math.max(0, fresh.length - COCKPIT_NOW_FRESH_LIMIT),
    // Hidden unread ones too: one of them may turn out to need the user.
    needText: [...waiting, ...fresh],
  };
}

/**
 * The next session that needs the user: waiting ones first, then finished
 * unread ones, skipping the session already on screen.
 */
export function nextCockpitSession(
  view: CockpitNowView,
  currentSessionId?: string,
): CockpitFavoriteSession | undefined {
  return [...view.waiting, ...view.fresh].find(
    ({ session }) =>
      session.id !== currentSessionId && session.projectId !== null,
  );
}

/** Keys of every session the overview lists. */
export function cockpitNowSessionKeys(
  view: CockpitNowView,
): ReadonlySet<string> {
  return new Set(
    [...view.waiting, ...view.working, ...view.fresh].map(
      ({ session }) => session.key,
    ),
  );
}

export function cockpitNowIsEmpty(view: CockpitNowView): boolean {
  return (
    view.waiting.length === 0 &&
    view.working.length === 0 &&
    view.fresh.length === 0
  );
}
