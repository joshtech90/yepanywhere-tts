import {
  type MutableRefObject,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Button, ButtonBase, IconButton } from "../components/ui/Button";
import { Menu, MenuItem, useMenuTrigger } from "../components/ui/Menu";
import { Textarea } from "../components/ui/Field";
import { useCurrentSourceRuntime } from "../contexts/SourceRuntimeContext";
import { useI18n } from "../i18n";
import { hasCoarsePointer } from "../lib/deviceDetection";
import {
  CockpitAttachmentDropCue,
  useCockpitAttachmentDropTarget,
} from "./CockpitAttachmentDropTarget";
import { CockpitDictationButton } from "./CockpitDictationButton";
import { CockpitPromptHistory } from "./CockpitPromptHistory";
import { PcIcon } from "./pocketclot/PcIcon";
import type { CockpitComposerSessionPort } from "./useCockpitComposer";
import { useCockpitComposer } from "./useCockpitComposer";
import { insertDictation, useCockpitDictation } from "./useCockpitDictation";
import styles from "./CockpitComposer.module.css";

export interface CockpitComposerProps {
  /**
   * Set when a larger surface (the whole session view) takes dropped files:
   * the composer then leaves dragging to it and publishes its attach
   * function here. Pasting stays with the composer.
   */
  dropTargetRef?: MutableRefObject<((files: File[]) => void) | null>;
  /** Follows a message that the server moved into a new session. */
  openSession?: (projectId: string, sessionId: string) => void;
  projectId: string;
  sessionId: string;
  sessionPort: CockpitComposerSessionPort;
}

function actionLabel(
  action: "send" | "steer" | "queue",
  t: ReturnType<typeof useI18n>["t"],
) {
  if (action === "steer") {
    return t("toolbarSteerTooltip").split("\n")[0] ?? t("toolbarSend");
  }
  if (action === "queue") return t("toolbarQueueLabel");
  return t("toolbarSend");
}

function wrapsComposerInput(input: HTMLTextAreaElement) {
  const style = window.getComputedStyle(input);
  const singleLineHeight =
    parseFloat(style.lineHeight) +
    parseFloat(style.paddingTop) +
    parseFloat(style.paddingBottom);
  return (
    input.scrollHeight >
    Math.max(singleLineHeight, parseFloat(style.minHeight)) + 1
  );
}

function CockpitComposerSession(props: CockpitComposerProps) {
  const { t } = useI18n();
  const composerInputId = useId();
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const restoreMenuFocusRef = useRef(false);
  const insertMenu = useMenuTrigger();
  const composer = useCockpitComposer(
    props.projectId,
    props.sessionId,
    props.sessionPort,
    props.openSession,
  );
  // The mic button takes focus when pressed, so the caret is remembered from
  // the textarea's own selection events rather than read at insert time.
  const lastSelectionRef = useRef<{ start: number; end: number } | null>(null);
  const dictatedDraft = (text: string, append = false) =>
    insertDictation(
      composerInputRef.current?.value ?? composer.draft,
      text,
      append ? null : lastSelectionRef.current,
    );
  const dictation = useCockpitDictation(
    async (text, sendDirectly) => {
      if (
        sendDirectly &&
        (await composer.submit(undefined, dictatedDraft(text, true).value))
      ) {
        lastSelectionRef.current = null;
        return;
      }
      const input = composerInputRef.current;
      if (!input) {
        // The session was left while the direct send failed; keep the words.
        composer.updateDetachedDraft(
          (draft) => insertDictation(draft, text, null).value,
        );
        return;
      }
      const next = dictatedDraft(text, sendDirectly);
      composer.setDraft(next.value, sendDirectly);
      lastSelectionRef.current = { start: next.caret, end: next.caret };
      // Phones would pop the keyboard over the transcript; leave focus there.
      if (hasCoarsePointer() && document.activeElement !== input) return;
      requestAnimationFrame(() => {
        const current = composerInputRef.current;
        if (!current) return;
        current.focus({ preventScroll: true });
        current.setSelectionRange(next.caret, next.caret);
      });
    },
    (text) => {
      composer.updateDetachedDraft(
        (draft) => insertDictation(draft, text, null).value,
      );
    },
  );
  const hasBlockedAttachment = composer.attachments.some(
    (attachment) => attachment.status !== "ready",
  );
  const hasContent =
    composer.draft.trim().length > 0 || composer.attachments.length > 0;
  const canQueue =
    !composer.submitting &&
    !hasBlockedAttachment &&
    dictation.state !== "transcribing" &&
    hasContent;
  const attachmentDrop = useCockpitAttachmentDropTarget(composer.attachFiles);
  const dropTargetRef = props.dropTargetRef;
  useEffect(() => {
    if (!dropTargetRef) return;
    const attach = composer.attachFiles;
    dropTargetRef.current = attach;
    return () => {
      if (dropTargetRef.current === attach) dropTargetRef.current = null;
    };
  }, [composer.attachFiles, dropTargetRef]);
  const dropHandlers = dropTargetRef
    ? { onPaste: attachmentDrop.handlers.onPaste }
    : attachmentDrop.handlers;
  const draft = composer.draft;
  const primaryAction = composer.actions.primary;
  const canSend =
    !composer.submitting &&
    !hasBlockedAttachment &&
    (dictation.state === "recording" ||
      (dictation.state === "idle" && hasContent));
  const send = () => {
    if (!canSend) return;
    if (dictation.state === "recording") dictation.stop(true);
    else void composer.submit();
  };
  const primaryLabel = composer.submitting
    ? t("pushToggleSending")
    : dictation.state === "recording"
      ? t(
          primaryAction === "steer"
            ? "cockpitDictationEndAndSteer"
            : primaryAction === "queue"
              ? "cockpitDictationEndAndQueue"
              : "cockpitDictationEndAndSend",
        )
      : actionLabel(primaryAction, t);

  useEffect(() => {
    if (!draft) {
      if (expanded) setExpanded(false);
      return;
    }
    if (expanded) return;
    if (draft.includes("\n")) {
      setExpanded(true);
      return;
    }
    if (
      typeof ResizeObserver !== "undefined" &&
      globalThis.CSS?.supports("field-sizing", "content")
    ) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      const input = composerInputRef.current;
      if (input && wrapsComposerInput(input)) setExpanded(true);
    });
    return () => cancelAnimationFrame(frame);
  }, [draft, expanded]);

  useEffect(() => {
    const input = composerInputRef.current;
    if (expanded || !input || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (input.value && wrapsComposerInput(input)) setExpanded(true);
    });
    observer.observe(input);
    return () => observer.disconnect();
  }, [expanded]);

  useLayoutEffect(() => {
    if (historyOpen || !restoreMenuFocusRef.current) return;
    restoreMenuFocusRef.current = false;
    insertMenu.anchorRef.current?.focus({ preventScroll: true });
  }, [historyOpen, insertMenu.anchorRef]);

  return (
    <section
      {...dropHandlers}
      className={styles.root}
      aria-label={t("sessionPlaceholderResume")}
      data-dragging-files={attachmentDrop.draggingFiles || undefined}
    >
      {composer.attachments.length > 0 && (
        <ul className={styles.attachments}>
          {composer.attachments.map((attachment) => (
            <li key={attachment.id} data-status={attachment.status}>
              <span className={styles.fileMark}>
                <PcIcon name="attach" />
              </span>
              <span className={styles.fileName} title={attachment.name}>
                {attachment.name}
              </span>
              {attachment.status === "uploading" && (
                <span className={styles.fileStatus}>
                  {attachment.progress}%
                </span>
              )}
              {attachment.status === "failed" && (
                <>
                  <span className={styles.fileError} title={attachment.error}>
                    {attachment.error}
                  </span>
                  <Button
                    onClick={() => composer.retryAttachment(attachment.id)}
                    size="small"
                    touchTarget="large"
                    variant="outline"
                  >
                    {t("cockpitSessionRetry")}
                  </Button>
                </>
              )}
              <IconButton
                label={t("attachmentRemove", { name: attachment.name })}
                onClick={() => composer.removeAttachment(attachment.id)}
                size="small"
                touchTarget="large"
              >
                <PcIcon name="close" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      <div
        className={
          expanded
            ? `${styles.composerBox} ${styles.expanded}`
            : styles.composerBox
        }
      >
        {/* biome-ignore lint/a11y/noLabelWithoutControl: The surface forwards clicks to the explicitly named textarea. */}
        <label
          aria-hidden="true"
          className={styles.focusSurface}
          htmlFor={composerInputId}
        />
        <div className={styles.insertActions}>
          <input
            className={styles.fileInput}
            multiple
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              if (files.length) composer.attachFiles(files);
              event.target.value = "";
            }}
            ref={fileInputRef}
            type="file"
          />
          <IconButton
            {...insertMenu.triggerProps}
            label={t("cockpitComposerInsert")}
            onClick={() => {
              setHistoryOpen(false);
              insertMenu.setOpen(!insertMenu.open);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") setHistoryOpen(false);
              insertMenu.triggerProps.onKeyDown(event);
            }}
            size="large"
            touchTarget="large"
            variant="ghost"
          >
            <PcIcon name="add-large" size="var(--pc-ic-lg)" />
          </IconButton>
          <Menu
            aria-label={t("cockpitComposerInsert")}
            anchorRef={insertMenu.anchorRef}
            onClose={insertMenu.close}
            open={insertMenu.open}
            placement="top-start"
          >
            <MenuItem
              icon={<PcIcon name="attach" />}
              onSelect={() => fileInputRef.current?.click()}
              tooltip={t("cockpitComposerAttachmentHint")}
            >
              {t("cockpitComposerAttachFile")}
            </MenuItem>
            <MenuItem
              icon={<PcIcon name="history" />}
              onSelect={() => setHistoryOpen(true)}
            >
              {t("cockpitPromptHistoryOpen")}
            </MenuItem>
          </Menu>
          <CockpitPromptHistory
            anchorRef={insertMenu.anchorRef}
            entries={composer.promptHistory}
            frequent={composer.frequentPrompts}
            onClose={(restoreFocus) => {
              restoreMenuFocusRef.current = restoreFocus;
              setHistoryOpen(false);
            }}
            onRemove={(text) => {
              composer.removePrompt(text);
              if (composer.promptHistory.length === 1) {
                setHistoryOpen(false);
                composerInputRef.current?.focus({ preventScroll: true });
              }
            }}
            onUse={(text) => {
              composer.setDraft(text);
              composerInputRef.current?.focus({ preventScroll: true });
            }}
            open={historyOpen}
          />
        </div>
        <Textarea
          className={styles.input}
          aria-label={t("sessionPlaceholderResume")}
          variant="composer"
          aria-keyshortcuts="R"
          data-cockpit-shortcut="composer"
          enterKeyHint="send"
          id={composerInputId}
          onChange={(event) => composer.setDraft(event.target.value)}
          onSelect={(event) => {
            lastSelectionRef.current = {
              start: event.currentTarget.selectionStart,
              end: event.currentTarget.selectionEnd,
            };
          }}
          onKeyDown={(event) => {
            dictation.discardOnEscape(event);
            if (
              event.key === "Enter" &&
              (event.ctrlKey || event.metaKey) &&
              !event.altKey &&
              !event.repeat &&
              !event.nativeEvent.isComposing &&
              event.keyCode !== 229
            ) {
              if (composer.actions.canQueue) {
                if (canQueue || dictation.state === "transcribing") {
                  event.preventDefault();
                }
                if (canQueue) void composer.submit("queue");
              }
              return;
            }
            if (
              event.key !== "Enter" ||
              event.shiftKey ||
              event.ctrlKey ||
              event.metaKey ||
              event.altKey ||
              event.repeat ||
              event.nativeEvent.isComposing ||
              event.keyCode === 229 ||
              hasCoarsePointer()
            ) {
              return;
            }
            event.preventDefault();
            send();
          }}
          ref={composerInputRef}
          rows={expanded ? 3 : 1}
          value={draft}
        />
        <div className={styles.actions}>
          <CockpitDictationButton dictation={dictation} variant="ghost" />
          {composer.actions.canQueue && primaryAction !== "queue" && (
            <IconButton
              aria-keyshortcuts="Control+Enter Meta+Enter"
              data-cockpit-shortcut="queue"
              disabled={!canQueue}
              label={t("toolbarQueueLabel")}
              onClick={() => void composer.submit("queue")}
              touchTarget="large"
            >
              <PcIcon name="history" />
            </IconButton>
          )}
          <ButtonBase
            aria-keyshortcuts={
              primaryAction === "queue" ? "Control+Enter Meta+Enter" : undefined
            }
            aria-label={primaryLabel}
            className={styles.roundAction}
            data-cockpit-shortcut={
              primaryAction === "queue" ? "queue" : undefined
            }
            disabled={!canSend}
            onClick={send}
            title={primaryLabel}
          >
            <PcIcon name="arrow-up" size="var(--pc-ic-lg)" />
          </ButtonBase>
        </div>
      </div>

      {composer.error && (
        <p className={styles.error} role="alert">
          {composer.error}
        </p>
      )}
      {dictation.error && (
        <p className={styles.error} role="alert">
          {dictation.error}
          {dictation.canRetry && (
            <>
              {" "}
              <Button onClick={dictation.retry} size="small" variant="outline">
                {t("cockpitDictationRetry")}
              </Button>
            </>
          )}
        </p>
      )}
      <CockpitAttachmentDropCue
        label={t("cockpitComposerDropFiles")}
        visible={attachmentDrop.draggingFiles}
      />
    </section>
  );
}

export function CockpitComposer(props: CockpitComposerProps) {
  const runtime = useCurrentSourceRuntime();
  const composerKey = JSON.stringify([
    runtime.sourceKey,
    props.projectId,
    props.sessionId,
  ]);

  return <CockpitComposerSession key={composerKey} {...props} />;
}
