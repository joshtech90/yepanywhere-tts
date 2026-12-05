import { type ReactNode, useId, useMemo } from "react";
import { Link } from "react-router-dom";
import type {
  CockpitRun,
  CockpitRunState,
  CockpitRunsResponse,
} from "../api/directoriesClient";
import { useI18n, type TranslationFn } from "../i18n";
import { CockpitSessionRow } from "./CockpitSessionRow";
import { CockpitStatusLed } from "./CockpitStatusLed";
import { formatCockpitActivityTime } from "./core/activityTime";
import type { CockpitFavoriteSession } from "./core/catalogSections";
import { createCockpitNavigation } from "./core/navigation";
import {
  type CockpitNowView,
  cockpitNowIsEmpty,
  nextCockpitSession,
} from "./core/now";
import type { CockpitLedTone } from "./core/statusLed";
import styles from "./CockpitNow.module.css";
import {
  type CockpitNowQueue,
  CockpitNowQueueBlock,
  cockpitQueueItems,
} from "./CockpitNowQueue";
import { CockpitNowUsage } from "./CockpitNowUsage";
import { PcIcon } from "./pocketclot/PcIcon";
import type { CockpitOrganizationController } from "./useCockpitOrganization";
import { useCockpitNowPreviews } from "./useCockpitNowPreviews";
import { useProjectQueues } from "../hooks/useProjectQueues";
import { useCockpitRuns } from "./useCockpitRuns";
import { useCockpitSessionMenu } from "./useCockpitSessionMenu";

/** A runs file the writer stopped refreshing says so instead of looking live. */
export const COCKPIT_RUNS_STALE_MS = 5 * 60 * 1000;

const RUN_TONE: Record<CockpitRunState, CockpitLedTone> = {
  running: "working",
  stuck: "waiting",
  failed: "error",
  finished: "fresh",
  paused: "idle",
};

function runStateLabel(state: CockpitRunState, t: TranslationFn): string {
  switch (state) {
    case "running":
      return t("cockpitRunRunning");
    case "stuck":
      return t("cockpitRunStuck");
    case "finished":
      return t("cockpitRunFinished");
    case "failed":
      return t("cockpitRunFailed");
    case "paused":
      return t("cockpitRunPaused");
  }
}

export function cockpitNowHasContent(
  view: CockpitNowView,
  runs: CockpitRunsResponse | null,
  queue: CockpitNowQueue | null = null,
): boolean {
  return (
    !cockpitNowIsEmpty(view) ||
    cockpitQueueItems(queue).length > 0 ||
    (runs?.configured === true &&
      (runs.runs.length > 0 || runs.updatedAt === null))
  );
}

function SessionBlock({
  basePath,
  onOpenMenu,
  rows,
  title,
  extra,
  showSince,
}: {
  basePath: string;
  onOpenMenu: ReturnType<typeof useCockpitSessionMenu>["open"];
  rows: CockpitFavoriteSession[];
  title: string;
  extra?: string;
  showSince?: boolean;
}) {
  const titleId = useId();
  const navigation = createCockpitNavigation(basePath);
  if (rows.length === 0) return null;
  return (
    <section aria-labelledby={titleId} className={styles.block}>
      <h3 className={styles.blockTitle} id={titleId}>
        <span>{title}</span>
        <span className={styles.count}>{rows.length}</span>
      </h3>
      <ul className={styles.list}>
        {rows.map(({ session, projectName }) => (
          <li key={session.key}>
            <CockpitSessionRow
              href={
                session.projectId
                  ? navigation.session(session.projectId, session.id)
                  : navigation.sessions
              }
              onOpenMenu={onOpenMenu}
              projectName={projectName || undefined}
              session={session}
              since={showSince ? session.activeSince : undefined}
              withPreview
            />
          </li>
        ))}
      </ul>
      {extra && <p className={styles.more}>{extra}</p>}
    </section>
  );
}

function RunRow({ run }: { run: CockpitRun }) {
  const { locale, t } = useI18n();
  const label = runStateLabel(run.state, t);
  const since = formatCockpitActivityTime(run.since, locale);
  const sign = formatCockpitActivityTime(run.lastSignAt, locale);
  return (
    <li className={styles.run}>
      <CockpitStatusLed quiet label={label} tone={RUN_TONE[run.state]} />
      <span className={styles.runTitle}>{run.title}</span>
      <span className={styles.runMeta}>
        <span>{label}</span>
        {since && (
          <time dateTime={run.since} title={since.title}>
            {t("cockpitNowSince", { time: since.label })}
          </time>
        )}
        {sign && run.state === "running" && (
          <time dateTime={run.lastSignAt} title={sign.title}>
            {t("cockpitNowLastSign", { time: sign.label })}
          </time>
        )}
      </span>
      {run.detail && <span className={styles.runDetail}>{run.detail}</span>}
    </li>
  );
}

function RunsBlock({
  runs,
  now,
}: {
  runs: CockpitRunsResponse | null;
  now: number;
}) {
  const { locale, t } = useI18n();
  const titleId = useId();
  if (!runs?.configured) return null;
  const updated = runs.updatedAt ? Date.parse(runs.updatedAt) : Number.NaN;
  const stale = Number.isNaN(updated) || now - updated > COCKPIT_RUNS_STALE_MS;
  if (runs.runs.length === 0 && !stale) return null;
  const updatedTime = formatCockpitActivityTime(
    runs.updatedAt ?? undefined,
    locale,
  );
  return (
    <section aria-labelledby={titleId} className={styles.block}>
      <h3 className={styles.blockTitle} id={titleId}>
        <span>{t("cockpitNowRuns")}</span>
        {runs.runs.length > 0 && (
          <span className={styles.count}>{runs.runs.length}</span>
        )}
      </h3>
      {stale && (
        <p className={styles.stale} role="status">
          {updatedTime
            ? t("cockpitNowRunsStale", { time: updatedTime.label })
            : t("cockpitNowRunsUnknown")}
        </p>
      )}
      {runs.runs.length > 0 && (
        <ul className={styles.list}>
          {runs.runs.map((run) => (
            <RunRow key={run.id} run={run} />
          ))}
        </ul>
      )}
    </section>
  );
}

export interface CockpitNowProps {
  basePath: string;
  now: number;
  organization: CockpitOrganizationController;
  queue: CockpitNowQueue | null;
  runs: CockpitRunsResponse | null;
  view: CockpitNowView;
}

/**
 * The "Jetzt" overview on the home canvas: what waits for the user, what
 * works, what finished unread, and the host's background runs. "Next" opens
 * the first session that needs the user.
 */
export function CockpitNow({
  basePath,
  now,
  organization,
  queue,
  runs,
  view,
}: CockpitNowProps) {
  const { t } = useI18n();
  const titleId = useId();
  const menu = useCockpitSessionMenu(organization);
  const navigation = createCockpitNavigation(basePath);
  const next = nextCockpitSession(view);
  const previewRows = useMemo(
    () => [...view.waiting, ...view.fresh],
    [view.waiting, view.fresh],
  );
  useCockpitNowPreviews(previewRows);

  return (
    <section aria-labelledby={titleId} className={styles.root}>
      <header className={styles.header}>
        <div className={styles.heading}>
          <h2 id={titleId}>{t("cockpitNowTitle")}</h2>
          <CockpitNowUsage />
        </div>
        {next?.session.projectId && (
          <Link
            className={styles.next}
            title={t("cockpitNowNextTitle", {
              name: next.session.title || t("cockpitUntitledSession"),
            })}
            to={navigation.session(next.session.projectId, next.session.id)}
          >
            <span>{t("cockpitNowNext")}</span>
            <PcIcon name="chevron-right" />
          </Link>
        )}
      </header>
      {cockpitNowIsEmpty(view) && (
        <p className={styles.calm}>{t("cockpitNowCalm")}</p>
      )}
      <SessionBlock
        basePath={basePath}
        onOpenMenu={menu.open}
        rows={view.waiting}
        title={t("cockpitNowWaiting")}
      />
      <SessionBlock
        basePath={basePath}
        onOpenMenu={menu.open}
        rows={view.working}
        showSince
        title={t("cockpitNowWorking")}
      />
      {queue && <CockpitNowQueueBlock queue={queue} />}
      <RunsBlock now={now} runs={runs} />
      <SessionBlock
        basePath={basePath}
        extra={
          view.freshHidden > 0
            ? t("cockpitNowFreshMore", { count: view.freshHidden })
            : undefined
        }
        onOpenMenu={menu.open}
        rows={view.fresh}
        title={t("cockpitNowFresh")}
      />
      {menu.element}
    </section>
  );
}

/**
 * The home canvas: the overview while there is something to show, otherwise
 * the given fallback (the quote on a desktop, nothing on a phone). Runs are
 * read only while the home canvas is on screen.
 */
export function CockpitHomeNow({
  fallback,
  projectIds,
  ...props
}: Omit<CockpitNowProps, "runs" | "now" | "queue"> & {
  fallback: ReactNode;
  /** Projects whose queued sessions the overview lists. */
  projectIds: readonly string[];
}) {
  const runs = useCockpitRuns();
  const queue = useProjectQueues(projectIds);
  const now = Date.now();
  if (!cockpitNowHasContent(props.view, runs, queue)) return <>{fallback}</>;
  return <CockpitNow {...props} now={now} queue={queue} runs={runs} />;
}
