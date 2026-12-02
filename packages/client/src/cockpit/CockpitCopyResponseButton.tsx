import { useCallback, useEffect, useState } from "react";
import { useI18n } from "../i18n";
import { writeClipboardText } from "../lib/clipboard";
import { IconButton } from "../components/ui/Button";
import { PcIcon } from "./pocketclot/PcIcon";
import styles from "./CockpitCopyResponseButton.module.css";

export interface CockpitCopyResponseButtonProps {
  text: string;
  target?: "prompt" | "response";
}

type CopyStatus = "idle" | "copied" | "error";

export function CockpitCopyResponseButton({
  text,
  target = "response",
}: CockpitCopyResponseButtonProps) {
  const { t } = useI18n();
  const [copying, setCopying] = useState(false);
  const [status, setStatus] = useState<CopyStatus>("idle");

  useEffect(() => {
    if (status === "idle") return;
    const timeout = globalThis.setTimeout(
      () => setStatus("idle"),
      status === "error" ? 12_000 : 4_500,
    );
    return () => globalThis.clearTimeout(timeout);
  }, [status]);

  const handleCopy = useCallback(async () => {
    if (copying) return;
    setCopying(true);
    setStatus("idle");
    const copied = await writeClipboardText(text);
    setCopying(false);
    setStatus(copied ? "copied" : "error");
  }, [copying, text]);

  const label =
    target === "prompt"
      ? status === "copied"
        ? t("cockpitSessionCopyPromptCopied")
        : status === "error"
          ? t("cockpitSessionCopyPromptFailed")
          : t("cockpitSessionCopyPrompt")
      : status === "copied"
        ? t("cockpitSessionCopyResponseCopied")
        : status === "error"
          ? t("cockpitSessionCopyResponseFailed")
          : t("cockpitSessionCopyResponse");

  return (
    <IconButton
      label={label}
      variant={
        status === "error"
          ? "danger-outline"
          : status === "copied"
            ? "success-outline"
            : "ghost"
      }
      size="small"
      touchTarget="large"
      data-state={status}
      disabled={copying}
      onClick={() => void handleCopy()}
      title={label}
      type="button"
    >
      <PcIcon
        name={
          status === "copied" ? "check" : status === "error" ? "error" : "copy"
        }
      />
      <span className={styles.feedback} aria-live="polite">
        {label}
      </span>
    </IconButton>
  );
}
