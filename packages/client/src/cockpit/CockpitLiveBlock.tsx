import { ButtonBase } from "../components/ui/Button";
import { useI18n, type TranslationFn } from "../i18n";
import { CockpitStatusLed } from "./CockpitStatusLed";
import { cockpitToolStatusLabel } from "./CockpitToolCall";
import { cockpitToolStatus } from "./core/toolDisplay";
import type { CockpitLiveEntry } from "./core/turnFold";
import { PcIcon } from "./pocketclot/PcIcon";
import { useCockpitActivityClock } from "./useCockpitActivityClock";
import styles from "./CockpitLiveBlock.module.css";

const MINUTE_MS = 60_000;

export function cockpitStepCount(count: number, t: TranslationFn) {
  return count === 1
    ? t("cockpitFoldStepsOne")
    : t("cockpitFoldSteps", { count });
}

function LiveDuration({ startedAt }: { startedAt: number }) {
  const { t } = useI18n();
  const elapsedMinutes = (now: number) =>
    Math.max(0, Math.floor((now - startedAt) / MINUTE_MS));
  const now = useCockpitActivityClock(
    (current) => startedAt + (elapsedMinutes(current) + 1) * MINUTE_MS,
  );
  return (
    <span> · {t("cockpitLiveSince", { count: elapsedMinutes(now) })}</span>
  );
}

export function CockpitLiveBlock({
  entry,
  working,
  waiting,
  onToggle,
}: {
  entry: CockpitLiveEntry;
  working: boolean;
  waiting: boolean;
  onToggle: (key: string) => void;
}) {
  const { t } = useI18n();
  const label = waiting
    ? t("cockpitSessionStateWaiting")
    : working
      ? t("cockpitSessionWorking")
      : t("cockpitLiveEnded");
  const startedAt = entry.startedAt ? Date.parse(entry.startedAt) : NaN;
  return (
    <div className={styles.block} data-entry-kind="live">
      <ButtonBase
        aria-expanded={entry.expanded}
        className={styles.toggle}
        onClick={() => onToggle(entry.disclosureKey)}
        title={entry.expanded ? t("cockpitFoldHide") : t("cockpitFoldShow")}
        type="button"
      >
        <span className={styles.heading}>
          <span aria-hidden="true">
            <CockpitStatusLed
              label=""
              quiet
              tone={waiting ? "waiting" : working ? "working" : "idle"}
            />
          </span>
          <span className={styles.headingText}>
            <strong>{label}</strong>
            {/* Thinking before the first step has nothing to count yet. */}
            {entry.steps > 0 && ` · ${cockpitStepCount(entry.steps, t)}`}
            {working && Number.isFinite(startedAt) && (
              <LiveDuration startedAt={startedAt} />
            )}
          </span>
          <PcIcon name="chevron-down" size="var(--pc-ic-sm)" />
        </span>
        {!entry.expanded &&
          entry.recentSteps.map((step) => {
            const status = cockpitToolStatus(step.tool.status, working);
            return (
              <span className={styles.step} key={step.key}>
                <strong className={styles.tool}>{step.tool.displayName}</strong>
                <span className={styles.summary}>
                  {step.tool.summary !== step.tool.displayName &&
                    step.tool.summary}
                </span>
                <span className={styles.status} data-status={status}>
                  {status === "complete" ? (
                    <span
                      aria-label={cockpitToolStatusLabel(status, t)}
                      role="img"
                    >
                      ✓
                    </span>
                  ) : (
                    cockpitToolStatusLabel(status, t)
                  )}
                </span>
              </span>
            );
          })}
        {!entry.expanded && entry.note && (
          <q className={styles.note}>{entry.note.spokenText}</q>
        )}
      </ButtonBase>
    </div>
  );
}
