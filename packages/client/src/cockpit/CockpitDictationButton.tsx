import { IconButton } from "../components/ui/Button";
import { useI18n } from "../i18n";
import styles from "./CockpitComposer.module.css";
import type { useCockpitDictation } from "./useCockpitDictation";

/** The mic toggle; renders nothing where the server offers no dictation. */
export function CockpitDictationButton({
  className,
  dictation,
}: {
  className?: string;
  dictation: ReturnType<typeof useCockpitDictation>;
}) {
  const { t } = useI18n();
  if (!dictation.available) return null;
  const recording = dictation.state === "recording";
  const label = recording
    ? t("cockpitDictationStop")
    : dictation.state === "transcribing"
      ? t("cockpitDictationTranscribing")
      : t("cockpitDictationStart");
  return (
    <IconButton
      aria-pressed={recording}
      className={className}
      data-state={dictation.state}
      disabled={dictation.state === "transcribing"}
      label={label}
      onClick={dictation.toggle}
      touchTarget="large"
      variant={recording ? "danger-outline" : "outline"}
    >
      <svg
        aria-hidden="true"
        className={
          recording
            ? `${styles.dictationIcon} ${styles.dictationIconRecording}`
            : styles.dictationIcon
        }
        viewBox="0 0 24 24"
      >
        {recording ? (
          <rect height="9" rx="1.5" width="9" x="7.5" y="7.5" />
        ) : (
          <>
            <rect height="11" rx="3" width="6" x="9" y="3.5" />
            <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5" />
          </>
        )}
      </svg>
    </IconButton>
  );
}
