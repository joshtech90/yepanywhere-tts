import { IconButton } from "../components/ui/Button";
import { Spinner } from "../components/ui/Spinner";
import { useI18n } from "../i18n";
import { PcIcon } from "./pocketclot/PcIcon";
import type { useCockpitDictation } from "./useCockpitDictation";
import { useCockpitLongPress } from "./useCockpitLongPress";
import styles from "./CockpitDictationButton.module.css";

export function CockpitDictationButton({
  dictation,
  variant = "outline",
}: {
  variant?: "outline" | "ghost";
  dictation: ReturnType<typeof useCockpitDictation>;
}) {
  const { t } = useI18n();
  const recording = dictation.state === "recording";
  const transcribing = dictation.state === "transcribing";
  const longPress = useCockpitLongPress(dictation.discard, 500, {
    enabled: recording,
    mouseDelayMs: 750,
  });
  if (!dictation.available && dictation.state === "idle") return null;
  const label = recording
    ? t("cockpitDictationStop")
    : transcribing
      ? t("cockpitDictationTranscribing")
      : t("cockpitDictationStart");
  return (
    <IconButton
      {...longPress}
      aria-keyshortcuts={recording ? "Escape" : undefined}
      aria-pressed={recording}
      data-state={dictation.state}
      disabled={transcribing}
      label={label}
      tooltip={recording ? t("cockpitDictationDiscardHint") : undefined}
      onClick={dictation.toggle}
      onContextMenu={(event) => {
        if (recording) event.preventDefault();
      }}
      onKeyDown={(event) => {
        if (recording && event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          dictation.discard();
        }
      }}
      touchTarget="large"
      variant={variant}
    >
      <span
        className={styles.indicator}
        data-recording={recording || undefined}
      >
        {transcribing ? (
          <Spinner size="small" />
        ) : (
          <PcIcon name="mic" size="var(--pc-ic-lg)" />
        )}
      </span>
    </IconButton>
  );
}
