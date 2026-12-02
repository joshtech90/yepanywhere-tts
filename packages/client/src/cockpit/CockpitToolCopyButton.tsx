import { useCallback, useEffect, useState } from "react";
import { writeClipboardText } from "../lib/clipboard";
import { IconButton } from "../components/ui/Button";
import { PcIcon } from "./pocketclot/PcIcon";
import styles from "./CockpitToolCopyButton.module.css";

export interface CockpitToolCopyButtonProps {
  copiedLabel: string;
  failedLabel: string;
  label: string;
  text: string;
}

type CopyStatus = "idle" | "copied" | "error";

export function CockpitToolCopyButton({
  copiedLabel,
  failedLabel,
  label,
  text,
}: CockpitToolCopyButtonProps) {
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

  const currentLabel =
    status === "copied"
      ? copiedLabel
      : status === "error"
        ? failedLabel
        : label;

  return (
    <IconButton
      label={currentLabel}
      variant={
        status === "error"
          ? "danger-outline"
          : status === "copied"
            ? "success-outline"
            : "outline"
      }
      size="small"
      touchTarget="large"
      data-state={status}
      disabled={copying}
      onClick={() => void handleCopy()}
      title={currentLabel}
      type="button"
    >
      <PcIcon
        name={
          status === "copied" ? "check" : status === "error" ? "error" : "copy"
        }
      />
      <span className={styles.feedback} aria-live="polite">
        {currentLabel}
      </span>
    </IconButton>
  );
}
