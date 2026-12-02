import { ButtonBase } from "../components/ui/Button";
import { useEffect, useRef, useState } from "react";
import { useI18n } from "../i18n";
import type {
  CockpitAttentionActionResult,
  CockpitAttentionPort,
} from "./useCockpitAttention";
import styles from "./CockpitStopButton.module.css";
import composerStyles from "./CockpitComposer.module.css";
import { PcIcon } from "./pocketclot/PcIcon";

export function CockpitStopButton({
  interruptible,
  stop,
}: Pick<CockpitAttentionPort, "interruptible" | "stop">) {
  const { t } = useI18n();
  const inFlightRef = useRef<symbol | null>(null);
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<CockpitAttentionActionResult | null>(
    null,
  );

  useEffect(() => {
    if (!interruptible) {
      inFlightRef.current = null;
      setPending(false);
      setResult(null);
    }
    return () => {
      inFlightRef.current = null;
    };
  }, [interruptible]);

  if (!interruptible) return null;

  const handleStop = async () => {
    if (inFlightRef.current) return;
    const attempt = Symbol();
    inFlightRef.current = attempt;
    setPending(true);
    setResult(null);
    try {
      const nextResult = await stop();
      if (inFlightRef.current === attempt) setResult(nextResult);
    } finally {
      if (inFlightRef.current === attempt) {
        inFlightRef.current = null;
        setPending(false);
      }
    }
  };

  const label = t("cockpitStopAction");
  const feedback = pending
    ? t("cockpitStopPending")
    : result?.kind === "accepted"
      ? t("cockpitStopAccepted")
      : "";
  return (
    <span className={styles.wrapper}>
      <ButtonBase
        aria-label={label}
        aria-keyshortcuts="Escape"
        className={`${composerStyles.roundAction} ${styles.stop}`}
        data-cockpit-shortcut="stop"
        disabled={pending}
        onClick={() => void handleStop()}
        title={feedback || label}
      >
        <PcIcon name="stop" size="var(--pc-ic-lg)" />
      </ButtonBase>
      <span className={styles.feedback} role="status">
        {feedback}
      </span>
      {result?.kind === "error" && (
        <span className={styles.error} role="alert">
          {t("cockpitStopFailed", {
            message: result.message || t("cockpitAttentionUnknownError"),
          })}
        </span>
      )}
    </span>
  );
}
