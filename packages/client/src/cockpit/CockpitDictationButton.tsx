import { IconButton } from "../components/ui/Button";
import { useI18n } from "../i18n";
import { PcIcon } from "./pocketclot/PcIcon";
import type { useCockpitDictation } from "./useCockpitDictation";

/** The mic toggle; renders nothing where the server offers no dictation. */
export function CockpitDictationButton({
  className,
  dictation,
  variant = "outline",
}: {
  className?: string;
  variant?: "outline" | "ghost";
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
      variant={recording ? "danger-outline" : variant}
    >
      <PcIcon name={recording ? "stop" : "mic"} size="var(--pc-ic-lg)" />
    </IconButton>
  );
}
