import { useEffect, useRef, type RefObject } from "react";
import { Button } from "../components/ui/Button";
import { Dialog } from "../components/ui/Dialog";
import { useI18n } from "../i18n";
import styles from "./CockpitShortcutHelp.module.css";

export interface CockpitShortcutButtonProps {
  onOpen: () => void;
  open: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
}

function KeyboardIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <rect x="3" y="6" width="18" height="12" rx="2" />
      <path d="M6.5 10h1M10 10h1M13.5 10h1M17 10h1M7.5 14h9" />
    </svg>
  );
}

export function CockpitShortcutButton({
  onOpen,
  open,
  triggerRef,
}: CockpitShortcutButtonProps) {
  const { t } = useI18n();
  return (
    <Button
      variant="ghost"
      touchTarget="large"
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-keyshortcuts="?"
      aria-label={t("cockpitShortcutsOpen")}
      className={styles.trigger}
      onClick={onOpen}
      ref={triggerRef}
      type="button"
    >
      <span className={styles.icon}>
        <KeyboardIcon />
      </span>
      <span className={styles.label}>{t("cockpitShortcutsNav")}</span>
    </Button>
  );
}

export interface CockpitShortcutDialogProps {
  focusReturnRef: RefObject<HTMLElement | null>;
  onClose: () => void;
  open: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
}

export function CockpitShortcutDialog({
  focusReturnRef,
  onClose,
  open,
  triggerRef,
}: CockpitShortcutDialogProps) {
  const { t } = useI18n();
  const wasOpenRef = useRef(false);

  useEffect(() => {
    if (open) {
      wasOpenRef.current = true;
      return;
    }
    if (wasOpenRef.current) {
      wasOpenRef.current = false;
      const focusTarget = focusReturnRef.current;
      const destination =
        focusTarget?.isConnected === true ? focusTarget : triggerRef.current;
      destination?.focus({ preventScroll: true });
    }
  }, [focusReturnRef, open, triggerRef]);

  if (!open) return null;

  const shortcuts = [
    ["/", t("cockpitShortcutSearch")],
    ["N", t("cockpitShortcutNewSession")],
    ["R", t("cockpitShortcutComposer")],
    ["Ctrl / ⌘ + Enter", t("cockpitShortcutQueue")],
    ["Esc", t("cockpitShortcutStop")],
    ["G S", t("cockpitShortcutSessions")],
    ["G P", t("cockpitShortcutProjects")],
    ["?", t("cockpitShortcutHelpAction")],
  ] as const;

  return (
    <Dialog
      title={t("cockpitShortcutsTitle")}
      description={t("cockpitShortcutsBody")}
      bodyClassName={styles.panel}
      onClose={onClose}
    >
      <dl>
        {shortcuts.map(([keys, label]) => (
          <div key={keys}>
            <dt>
              {keys.split(" ").map((key) => (
                <kbd key={key}>{key}</kbd>
              ))}
            </dt>
            <dd>{label}</dd>
          </div>
        ))}
      </dl>
      <p className={styles.note}>{t("cockpitShortcutsEditingNote")}</p>
    </Dialog>
  );
}
