import type { ReactNode } from "react";
import { useI18n, type TranslationFn } from "../i18n";
import { CockpitStatusLed } from "./CockpitStatusLed";
import styles from "./CockpitWorkingStatus.module.css";
import type {
  CockpitSessionState,
  CockpitTranscriptEntry,
} from "./core/sessionDetail";
import { cockpitLedToneForState } from "./core/statusLed";

function currentStep(
  entries: readonly CockpitTranscriptEntry[],
  t: TranslationFn,
): string {
  for (let index = entries.length - 1; index >= 0; index--) {
    const entry = entries[index];
    if (!entry || entry.kind === "user" || entry.turnAborted) break;
    if (entry.kind === "tool" && entry.tool.status === "pending") {
      const { displayName, summary } = entry.tool;
      return summary && summary !== displayName
        ? `${displayName} · ${summary}`
        : displayName;
    }
    if (entry.kind === "assistant") {
      if (entry.text.some((segment) => segment.isStreaming)) {
        return t("cockpitWorkWriting");
      }
      if (entry.thinking.some((segment) => segment.status === "streaming")) {
        return t("cockpitWorkThinking");
      }
    }
    if (entry.turnStart) break;
  }
  return t("cockpitWorkPreparing");
}

export function CockpitWorkingStatus({
  entries,
  state,
  stateLabel,
  action,
}: {
  entries: readonly CockpitTranscriptEntry[];
  state: CockpitSessionState;
  stateLabel: string;
  action: ReactNode;
}) {
  const { t } = useI18n();
  const working = state === "active" || state === "external";
  const step = working ? currentStep(entries, t) : null;
  const label = working
    ? t(
        state === "external"
          ? "cockpitSessionWorkingElsewhere"
          : "cockpitSessionWorking",
      )
    : stateLabel;
  return (
    <div className={styles.row}>
      <div className={styles.status} role="status">
        <span aria-hidden="true">
          <CockpitStatusLed label="" tone={cockpitLedToneForState(state)} />
        </span>
        <strong>{label}</strong>
        {step && (
          <span className={styles.step} title={step}>
            {step}
          </span>
        )}
      </div>
      {action}
    </div>
  );
}
