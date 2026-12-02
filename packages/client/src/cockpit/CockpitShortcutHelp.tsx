import { useEffect, useRef, type RefObject } from "react";
import { Dialog } from "../components/ui/Dialog";
import { useI18n } from "../i18n";
import styles from "./CockpitShortcutHelp.module.css";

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
