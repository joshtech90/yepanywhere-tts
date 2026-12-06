import type {
  ProjectQueueDispatchState,
  ProjectQueueItemSummary,
} from "@yep-anywhere/shared";
import { useId, useState } from "react";
import { Button, IconButton } from "../components/ui/Button";
import { confirmDialog } from "../components/ui/ConfirmDialog";
import type { UseProjectQueuesResult } from "../hooks/useProjectQueues";
import { useI18n } from "../i18n";
import { CockpitStatusLed } from "./CockpitStatusLed";
import { cockpitProjectName, cockpitProjectPathFromId } from "./core/catalog";
import styles from "./CockpitNow.module.css";
import { PcIcon } from "./pocketclot/PcIcon";

export type CockpitNowQueue = Pick<
  UseProjectQueuesResult,
  "items" | "dispatchState" | "deleteItem" | "retryItem" | "resumeDispatch"
>;

/**
 * New sessions waiting for a quiet project. Messages queued for an existing
 * session belong to that session's own view, so they stay out here.
 */
export function cockpitQueueItems(
  queue: Pick<CockpitNowQueue, "items"> | null,
): readonly ProjectQueueItemSummary[] {
  return (queue?.items ?? []).filter(
    (item) => item.target.type === "new-session",
  );
}

function QueueRow({
  item,
  queue,
}: {
  item: ProjectQueueItemSummary;
  queue: CockpitNowQueue;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const project = cockpitProjectName(
    undefined,
    cockpitProjectPathFromId(item.projectId),
  );
  const title = item.messagePreview.trim() || t("cockpitUntitledSession");
  const state =
    item.status === "failed"
      ? t("cockpitNowQueueFailed")
      : item.status === "dispatching"
        ? t("cockpitNowQueueStarting")
        : t("cockpitNowQueueWaiting", { project });

  const act = async (action: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    try {
      await action();
    } catch {
      // The server refused or was unreachable; the row stays as it was.
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  const remove = async () => {
    const confirmed = await confirmDialog({
      title: t("cockpitNowQueueRemoveTitle"),
      message: title,
      confirmLabel: t("cockpitNowQueueRemove"),
      tone: "danger",
    });
    if (confirmed) await act(() => queue.deleteItem(item.projectId, item.id));
  };

  return (
    <li className={styles.queueRow}>
      <CockpitStatusLed
        quiet
        label={state}
        tone={
          item.status === "failed"
            ? "error"
            : item.status === "dispatching"
              ? "working"
              : "idle"
        }
      />
      <span className={styles.runTitle}>{title}</span>
      <span className={styles.runMeta}>
        <span>{state}</span>
        {item.status !== "queued" && <span>{project}</span>}
      </span>
      {item.status === "failed" && item.lastError && (
        <span className={styles.runDetail}>{item.lastError}</span>
      )}
      {failed && (
        <span className={styles.runDetail} role="alert">
          {t("cockpitNowQueueActionFailed")}
        </span>
      )}
      <span className={styles.queueActions}>
        {item.status === "failed" && (
          <IconButton
            variant="ghost"
            touchTarget="large"
            disabled={busy}
            label={t("cockpitNowQueueRetry")}
            onClick={() =>
              void act(() => queue.retryItem(item.projectId, item.id))
            }
          >
            <PcIcon name="refresh" />
          </IconButton>
        )}
        {item.status !== "dispatching" && (
          <IconButton
            variant="ghost"
            touchTarget="large"
            disabled={busy}
            label={t("cockpitNowQueueRemove")}
            onClick={() => void remove()}
          >
            <PcIcon name="trash" />
          </IconButton>
        )}
      </span>
    </li>
  );
}

function pausedAfterTrouble(state: ProjectQueueDispatchState): boolean {
  return state.status === "paused";
}

/**
 * New sessions waiting for their project to become quiet. A paused queue
 * (after a crash, or paused by hand) says so and can be resumed, because
 * otherwise nothing in it would ever start.
 */
export function CockpitNowQueueBlock({ queue }: { queue: CockpitNowQueue }) {
  const { t } = useI18n();
  const titleId = useId();
  const [resuming, setResuming] = useState(false);
  const [resumeFailed, setResumeFailed] = useState(false);
  const items = cockpitQueueItems(queue);
  if (items.length === 0) return null;
  return (
    <section aria-labelledby={titleId} className={styles.block}>
      <h3 className={styles.blockTitle} id={titleId}>
        <span>{t("cockpitNowQueue")}</span>
        <span className={styles.count}>{items.length}</span>
      </h3>
      {pausedAfterTrouble(queue.dispatchState) && (
        <p className={styles.stale} role="status">
          {t("cockpitNowQueuePaused")}{" "}
          <Button
            size="small"
            variant="outline"
            disabled={resuming}
            onClick={() => {
              setResuming(true);
              setResumeFailed(false);
              void queue
                .resumeDispatch()
                .catch(() => setResumeFailed(true))
                .finally(() => setResuming(false));
            }}
          >
            {t("cockpitNowQueueResume")}
          </Button>
          {resumeFailed && (
            <span role="alert"> {t("cockpitNowQueueActionFailed")}</span>
          )}
        </p>
      )}
      <ul className={styles.list}>
        {items.map((item) => (
          <QueueRow item={item} key={item.id} queue={queue} />
        ))}
      </ul>
    </section>
  );
}
