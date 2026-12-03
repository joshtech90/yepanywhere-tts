import { PcIcon } from "./pocketclot/PcIcon";
import {
  type FormEvent,
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button } from "../components/ui/Button";
import { TextInput } from "../components/ui/Field";
import { Menu, MenuItem } from "../components/ui/Menu";
import { Popover, type PopoverPoint } from "../components/ui/Popover";
import { useI18n } from "../i18n";
import styles from "./CockpitSessionMenu.module.css";

export interface CockpitSessionMenuProps {
  open: boolean;
  anchor: PopoverPoint | null;
  sessionTitle: string;
  pinned: boolean;
  busy: boolean;
  onClose: () => void;
  onTogglePin: () => void;
  onRename: (title: string) => Promise<boolean>;
  onArchive: () => Promise<boolean>;
  /** Hiding stops a running turn, so only then does it ask first. */
  confirmArchive?: boolean;
  /** Without it the menu offers only renaming and the last action. */
  showPin?: boolean;
  /**
   * Wording for another kind of item (a favourite folder): its own name in
   * the menu label and rename field, and what the last action does.
   */
  copy?: CockpitItemMenuCopy;
  /** Further actions of another kind of item, listed before renaming. */
  actions?: CockpitItemMenuAction[];
}

export interface CockpitItemMenuAction {
  id: string;
  icon: ReactNode;
  label: string;
  disabled?: boolean;
  onSelect: () => void;
}

export interface CockpitItemMenuCopy {
  ariaLabel: string;
  renameInput: string;
  renameError: string;
  archive: string;
  archiveError: string;
}

type MenuView = "menu" | "rename" | "archive";

export function CockpitSessionMenu({
  open,
  anchor,
  sessionTitle,
  pinned,
  busy,
  onClose,
  onTogglePin,
  onRename,
  onArchive,
  confirmArchive = true,
  showPin = true,
  copy,
  actions,
}: CockpitSessionMenuProps) {
  const { t } = useI18n();
  const [view, setView] = useState<MenuView>("menu");
  const [renameTitle, setRenameTitle] = useState(sessionTitle);
  const [renameError, setRenameError] = useState<string | null>(null);
  const [isRenaming, setIsRenaming] = useState(false);
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const [isArchiving, setIsArchiving] = useState(false);
  const generationRef = useRef(0);
  const renameInputRef = useRef<HTMLInputElement>(null);
  const archiveCancelButtonRef = useRef<HTMLButtonElement>(null);
  const prevActiveElementRef = useRef<HTMLElement | null>(null);

  // Reset internal states whenever the menu opens or session changes
  useEffect(() => {
    if (open) {
      setView("menu");
      setRenameTitle(sessionTitle);
      setRenameError(null);
      setArchiveError(null);
      setIsRenaming(false);
      setIsArchiving(false);
    }
  }, [open, sessionTitle]);

  // A dismissed menu must not close or update a later menu on completion.
  // Only opening and closing count: a successful rename reports its new
  // title before it resolves, and must still close this menu.
  // biome-ignore lint/correctness/useExhaustiveDependencies: open is the trigger
  useEffect(() => {
    generationRef.current += 1;
    return () => {
      generationRef.current += 1;
    };
  }, [open]);

  useLayoutEffect(() => {
    if (!open) return;
    if (view === "rename") {
      renameInputRef.current?.focus({ preventScroll: true });
      renameInputRef.current?.select();
    } else if (view === "archive") {
      archiveCancelButtonRef.current?.focus({ preventScroll: true });
    }
  }, [open, view]);

  // Restore focus to original trigger when menu closes
  useEffect(() => {
    if (!open && prevActiveElementRef.current) {
      if (prevActiveElementRef.current.isConnected) {
        prevActiveElementRef.current.focus();
      }
      prevActiveElementRef.current = null;
    }
  }, [open]);

  useEffect(() => {
    return () => {
      if (prevActiveElementRef.current?.isConnected) {
        prevActiveElementRef.current.focus();
      }
    };
  }, []);

  const handleTogglePin = () => {
    onTogglePin();
  };

  const handleRenameSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = renameTitle.trim();
    if (!trimmed || busy || isRenaming) {
      return;
    }
    const generation = generationRef.current;
    setIsRenaming(true);
    setRenameError(null);
    try {
      const success = await onRename(trimmed);
      if (generationRef.current !== generation) return;
      if (success) {
        onClose();
      } else {
        setRenameError(copy?.renameError ?? t("cockpitSessionMenuRenameError"));
      }
    } catch {
      if (generationRef.current !== generation) return;
      setRenameError(copy?.renameError ?? t("cockpitSessionMenuRenameError"));
    } finally {
      if (generationRef.current === generation) setIsRenaming(false);
    }
  };

  const handleArchiveConfirm = async () => {
    if (busy || isArchiving) {
      return;
    }
    const generation = generationRef.current;
    setIsArchiving(true);
    setArchiveError(null);
    try {
      const success = await onArchive();
      if (generationRef.current !== generation) return;
      if (success) {
        onClose();
      } else {
        setArchiveError(
          copy?.archiveError ?? t("cockpitSessionMenuArchiveError"),
        );
      }
    } catch {
      if (generationRef.current !== generation) return;
      setArchiveError(
        copy?.archiveError ?? t("cockpitSessionMenuArchiveError"),
      );
    } finally {
      if (generationRef.current === generation) setIsArchiving(false);
    }
  };

  if (!open || !anchor) {
    return null;
  }

  const isSaveDisabled = renameTitle.trim().length === 0 || busy || isRenaming;

  const label =
    copy?.ariaLabel ?? t("cockpitSessionMenuAriaLabel", { name: sessionTitle });
  if (view === "menu") {
    return (
      <Menu
        open
        autoFocus="always"
        aria-label={label}
        anchorPoint={anchor}
        offset={0}
        onClose={onClose}
        onFocus={(event) => {
          if (
            !prevActiveElementRef.current &&
            event.relatedTarget instanceof HTMLElement &&
            !event.currentTarget.contains(event.relatedTarget)
          ) {
            prevActiveElementRef.current = event.relatedTarget;
          }
        }}
        className={styles.menu}
      >
        {archiveError && (
          <div role="status" className={styles.error}>
            {archiveError}
          </div>
        )}
        {showPin && (
          <MenuItem
            icon={<PcIcon name={pinned ? "pin-filled" : "pin"} />}
            onSelect={handleTogglePin}
            disabled={busy}
          >
            {t(pinned ? "cockpitSessionMenuUnpin" : "cockpitSessionMenuPin")}
          </MenuItem>
        )}
        {actions?.map((action) => (
          <MenuItem
            disabled={busy || action.disabled}
            icon={action.icon}
            key={action.id}
            onSelect={action.onSelect}
          >
            {action.label}
          </MenuItem>
        ))}
        <MenuItem
          icon={<PcIcon name="edit" />}
          keepOpen
          onSelect={() => setView("rename")}
          disabled={busy}
        >
          {t("cockpitSessionMenuRename")}
        </MenuItem>
        <MenuItem
          keepOpen
          tone="danger"
          icon={<PcIcon name={showPin ? "visibility-off" : "trash"} />}
          onSelect={() =>
            confirmArchive ? setView("archive") : void handleArchiveConfirm()
          }
          disabled={busy}
        >
          {copy?.archive ?? t("cockpitSessionMenuArchive")}
        </MenuItem>
      </Menu>
    );
  }

  return (
    <Popover
      open
      anchorPoint={anchor}
      offset={0}
      role="dialog"
      aria-label={label}
      className={styles.menu}
      surface="card"
      onClose={onClose}
    >
      {view === "rename" && (
        <form className={styles.renameForm} onSubmit={handleRenameSubmit}>
          <TextInput
            touchTarget="large"
            ref={renameInputRef}
            type="text"
            value={renameTitle}
            onChange={(event) => {
              setRenameTitle(event.target.value);
              if (renameError) {
                setRenameError(null);
              }
            }}
            disabled={busy || isRenaming}
            aria-label={copy?.renameInput ?? t("cockpitSessionMenuRenameInput")}
          />
          {renameError && (
            <div role="status" className={styles.error}>
              {renameError}
            </div>
          )}
          <div className={styles.buttonRow}>
            <Button
              size="large"
              touchTarget="large"
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={busy || isRenaming}
            >
              {t("cockpitSessionMenuCancel")}
            </Button>
            <Button
              size="large"
              touchTarget="large"
              type="submit"
              variant="primary"
              disabled={isSaveDisabled}
            >
              {t("cockpitSessionMenuSave")}
            </Button>
          </div>
        </form>
      )}

      {view === "archive" && (
        <div className={styles.archivePanel}>
          <p className={styles.confirmText}>
            {t("cockpitSessionMenuArchiveConfirm", { name: sessionTitle })}
          </p>
          {archiveError && (
            <div role="status" className={styles.error}>
              {archiveError}
            </div>
          )}
          <div className={styles.buttonRow}>
            <Button
              size="large"
              touchTarget="large"
              ref={archiveCancelButtonRef}
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={busy || isArchiving}
            >
              {t("cockpitSessionMenuCancel")}
            </Button>
            <Button
              size="large"
              touchTarget="large"
              type="button"
              variant="danger"
              onClick={handleArchiveConfirm}
              disabled={busy || isArchiving}
            >
              {t("cockpitSessionMenuArchiveConfirmAction")}
            </Button>
          </div>
        </div>
      )}
    </Popover>
  );
}
