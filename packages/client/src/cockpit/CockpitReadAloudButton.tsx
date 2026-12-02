import { useCallback, useSyncExternalStore } from "react";
import { useI18n } from "../i18n";
import {
  getReadAloudFailedToken,
  getReadAloudState,
  getReadAloudToken,
  pauseReadAloud,
  playReadAloud,
  resumeReadAloud,
  stopReadAloud,
  subscribeReadAloud,
} from "../lib/readAloud";
import { IconButton } from "../components/ui/Button";
import { PcIcon } from "./pocketclot/PcIcon";
import styles from "./CockpitReadAloudButton.module.css";

export interface CockpitReadAloudButtonProps {
  id: string;
  text: string;
}

function readAloudSnapshot(): string {
  return `${getReadAloudState()}\0${getReadAloudToken() ?? ""}\0${
    getReadAloudFailedToken() ?? ""
  }`;
}

export function CockpitReadAloudButton({
  id,
  text,
}: CockpitReadAloudButtonProps) {
  const { t } = useI18n();
  useSyncExternalStore(subscribeReadAloud, readAloudSnapshot, () => "idle\0\0");
  const liveState = getReadAloudState();
  const active = getReadAloudToken() === id && liveState !== "idle";
  const loading = active && liveState === "loading";
  const playing = active && liveState === "playing";
  const paused = active && liveState === "paused";
  const failed = !active && getReadAloudFailedToken() === id;
  const actionLabel = playing
    ? t("cockpitSessionReadAloudPause")
    : paused
      ? t("cockpitSessionReadAloudResume")
      : loading
        ? t("cockpitSessionReadAloudStop")
        : failed
          ? t("cockpitSessionReadAloudRetry")
          : t("cockpitSessionReadAloud");
  const visibleLabel = loading
    ? t("cockpitSessionReadAloudPreparing")
    : failed
      ? t("cockpitSessionReadAloudFailed")
      : actionLabel;
  // Playing pauses and a pause resumes, like PocketClaude; while audio is
  // still being prepared the control cancels it.
  const handleClick = useCallback(() => {
    if (playing) {
      pauseReadAloud();
    } else if (paused) {
      resumeReadAloud();
    } else if (loading) {
      stopReadAloud();
    } else {
      void playReadAloud(text, id);
    }
  }, [id, loading, paused, playing, text]);

  return (
    <IconButton
      label={actionLabel}
      variant={failed ? "danger-outline" : active ? "success-outline" : "ghost"}
      size="small"
      touchTarget="large"
      aria-pressed={active}
      data-state={
        loading
          ? "loading"
          : playing
            ? "playing"
            : paused
              ? "paused"
              : failed
                ? "error"
                : "idle"
      }
      onClick={handleClick}
      title={actionLabel}
      type="button"
    >
      <PcIcon
        name={
          playing ? "pause" : paused ? "play" : loading ? "stop" : "speaker"
        }
      />
      <span className={styles.feedback} aria-live="polite">
        {visibleLabel}
      </span>
    </IconButton>
  );
}
