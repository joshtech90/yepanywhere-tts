import { Button, ButtonBase } from "../components/ui/Button";
import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { isSessionCreationPending } from "@yep-anywhere/shared";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { SessionCreationNotice } from "../components/SessionCreationNotice";
import { CockpitMarkdown } from "./CockpitMarkdown";
import { useServerSettings } from "../hooks/useServerSettings";
import { useCurrentSourceRuntime } from "../contexts/SourceRuntimeContext";
import { useI18n, type TranslationFn } from "../i18n";
import {
  CockpitAttachmentDropCue,
  useCockpitAttachmentDropTarget,
} from "./CockpitAttachmentDropTarget";
import { CockpitAttentionCard } from "./CockpitAttentionCard";
import { CockpitCopyResponseButton } from "./CockpitCopyResponseButton";
import { useCockpitDrawerOpener } from "./CockpitMobileDrawer";
import { CockpitReadAloudButton } from "./CockpitReadAloudButton";
import { CockpitComposer } from "./CockpitComposer";
import { CockpitSessionInfo } from "./CockpitSessionInfo";
import { CockpitQuickActions } from "./CockpitQuickActions";
import { CockpitStatusLed } from "./CockpitStatusLed";
import { CockpitStopButton } from "./CockpitStopButton";
import {
  CockpitProviderLogo,
  cockpitProviderBrand,
  cockpitProviderBrandName,
} from "./CockpitProviderLogo";
import { PcIcon } from "./pocketclot/PcIcon";
import { cockpitModelName } from "./core/modelLabel";
import { CockpitTranscriptWindow } from "./CockpitTranscriptWindow";
import contentStyles from "./CockpitSessionContent.module.css";
import styles from "./CockpitSessionDetail.module.css";
import entryStyles from "./CockpitTranscriptEntry.module.css";
import { CockpitToolCall } from "./CockpitToolCall";
import { CockpitLiveBlock, cockpitStepCount } from "./CockpitLiveBlock";
import { CockpitWorkingStatus } from "./CockpitWorkingStatus";
import { createCockpitNavigation } from "./core/navigation";
import { countEntriesBeforeCockpitScrollAnchor } from "./core/scrollAnchor";
import {
  deriveCockpitSessionState,
  type CockpitAssistantEntry,
  type CockpitOutgoingEntry,
  type CockpitSessionState,
} from "./core/sessionDetail";
import { cockpitSessionTitle } from "./core/sessionTitle";
import type { CockpitShellState } from "./core/shellState";
import { cockpitLedToneForState } from "./core/statusLed";
import { selectCockpitTranscriptSnapshot } from "./core/transcriptScheduling";
import {
  COCKPIT_LIVE_KEY,
  foldCockpitTurns,
  isCockpitFoldControl,
  type CockpitDisplayEntry,
  type CockpitFoldEntry,
} from "./core/turnFold";
import { cockpitProjectName, cockpitProjectPathFromId } from "./core/catalog";
import { useCockpitAutoReadAloud } from "./useCockpitAutoReadAloud";
import { useCockpitOwnModelOnly } from "./useCockpitOwnModelOnly";
import { useCockpitSessionDetail } from "./useCockpitSessionDetail";
import { useCockpitSessionRead } from "./useCockpitSessionRead";
import { cockpitContextUsage } from "./core/contextUsage";
import { cockpitHandoffSuggestion } from "./core/handoff";
import { useProviderRuntimeStatusForSession } from "../lib/clientSummaryStore";

export interface CockpitSessionDetailProps {
  basePath: string;
  studio?: boolean;
  /** The next session that needs the user, offered as "Next" in the header. */
  nextSession?: { href: string; title: string };
  /** Tells the list that this session works in another program right now. */
  onWorkingElsewhereChange?: (sessionId: string, working: boolean) => void;
  projectId: string;
  projectPath?: string;
  renameSession?: (id: string, title: string) => Promise<boolean>;
  selfLabel?: string;
  sessionId: string;
  shellKind: CockpitShellState["kind"];
}

function sessionStateLabel(state: CockpitSessionState, t: TranslationFn) {
  switch (state) {
    case "active":
      return t("cockpitSessionStateActive");
    case "external":
      return t("cockpitSessionStateExternal");
    case "waiting":
      return t("cockpitSessionStateWaiting");
    case "reconnecting":
      return t("cockpitSessionStateReconnecting");
    case "complete":
      return t("cockpitSessionStateComplete");
    case "offline":
      return t("cockpitSessionStateOffline");
    case "error":
      return t("cockpitSessionStateError");
  }
}

function entryTime(timestamp: string | undefined, locale: string) {
  if (!timestamp) return null;
  const parsed = Date.parse(timestamp);
  if (Number.isNaN(parsed)) return null;
  return new Date(parsed).toLocaleTimeString(locale, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

function findTranscriptEntryElement(container: HTMLElement, entryKey: string) {
  return [
    ...container.querySelectorAll<HTMLElement>("[data-cockpit-entry-key]"),
  ].find((element) => element.dataset.cockpitEntryKey === entryKey);
}

function AssistantContent({
  entry,
  basePath,
  projectId,
  sessionId,
  onVisualizationToggle,
  visualizationsEnabled,
}: {
  entry: CockpitAssistantEntry;
  basePath: string;
  projectId: string;
  sessionId: string;
  onVisualizationToggle: () => void;
  visualizationsEnabled: boolean;
}) {
  const { t } = useI18n();
  return (
    <>
      {entry.thinking.map((thinking) => (
        <details className={contentStyles.thinking} key={thinking.id}>
          <summary>
            <span className={contentStyles.thinkingChevron}>
              <PcIcon name="chevron-down" size="var(--pc-ic-sm)" />
            </span>
            <span>{t("cockpitSessionThinking")}</span>
            {thinking.status === "streaming" && (
              <span className={entryStyles.streamingLabel}>
                {t("cockpitSessionThinkingStreaming")}
              </span>
            )}
          </summary>
          <p>{thinking.text}</p>
        </details>
      ))}
      {entry.text.map((segment) => (
        <div className={contentStyles.responseSegment} key={segment.id}>
          {segment.augmentHtml && !segment.isStreaming ? (
            <CockpitMarkdown
              className={contentStyles.renderedMarkdown}
              html={segment.augmentHtml}
              basePath={basePath}
              projectId={projectId}
              sessionId={sessionId}
              onVisualizationToggle={onVisualizationToggle}
              visualizationsEnabled={visualizationsEnabled}
            />
          ) : (
            <div className={contentStyles.plainText}>{segment.text}</div>
          )}
          {segment.abortedMidStream && (
            <p className={contentStyles.interrupted}>
              {t("cockpitSessionInterrupted")}
            </p>
          )}
        </div>
      ))}
    </>
  );
}

function outgoingStatusLabel(entry: CockpitOutgoingEntry, t: TranslationFn) {
  switch (entry.status) {
    case "sending":
      return t("cockpitSessionOutgoingSending");
    case "paused":
      return t("cockpitSessionOutgoingPaused");
    case "command":
      return entry.loop
        ? t("cockpitSessionOutgoingLoop", {
            completed: entry.loop.completed,
            total: entry.loop.total,
          })
        : t("cockpitSessionOutgoingCommand");
    case "patient":
      return entry.position && entry.position > 1
        ? t("cockpitSessionOutgoingPatientAt", { position: entry.position })
        : t("cockpitSessionOutgoingPatient");
    case "queued":
      return entry.position && entry.position > 1
        ? t("cockpitSessionOutgoingQueuedAt", { position: entry.position })
        : t("cockpitSessionOutgoingQueued");
  }
}

/**
 * A sent prompt the provider has not taken yet stays where it will land, faded
 * and labelled, instead of vanishing until its turn comes (Joscha 02.10.2026).
 */
function OutgoingEntry({
  entry,
  locale,
}: {
  entry: CockpitOutgoingEntry;
  locale: string;
}) {
  const { t } = useI18n();
  const time = entryTime(entry.timestamp, locale);
  return (
    <article
      className={`${entryStyles.userEntry} ${entryStyles.outgoingEntry}`}
      data-entry-kind="outgoing"
      data-outgoing-status={entry.status}
    >
      <header className={entryStyles.entryHeader}>
        <strong>{t("cockpitSessionUser")}</strong>
        <span className={entryStyles.outgoingStatus}>
          {outgoingStatusLabel(entry, t)}
          {time && <time dateTime={entry.timestamp}>{time}</time>}
        </span>
      </header>
      {entry.text && <div className={entryStyles.userText}>{entry.text}</div>}
      {entry.attachments.length > 0 && (
        <ul
          aria-label={t("cockpitSessionAttachments")}
          className={entryStyles.userAttachments}
        >
          {entry.attachments.map((file, index) => (
            <li key={`${file.name}\0${index}`}>
              <span>{file.name}</span>
              <small>{file.size}</small>
            </li>
          ))}
        </ul>
      )}
      {entry.attachmentCount !== undefined && (
        <p className={entryStyles.outgoingAttachmentCount}>
          {t("cockpitSessionOutgoingAttachmentCount", {
            count: entry.attachmentCount,
          })}
        </p>
      )}
    </article>
  );
}

function foldLabel(entry: CockpitFoldEntry, t: TranslationFn) {
  const parts: string[] = [];
  if (entry.warning) {
    parts.push(
      t(
        entry.warning === "aborted"
          ? "cockpitFoldAborted"
          : "cockpitFoldUnfinished",
      ),
    );
  }
  if (entry.steps > 0) parts.push(cockpitStepCount(entry.steps, t));
  if (entry.notes > 0 && !entry.warning) {
    parts.push(
      entry.notes === 1
        ? t("cockpitFoldNotesOne")
        : t("cockpitFoldNotes", { count: entry.notes }),
    );
  }
  if (entry.failed) parts.push(t("cockpitFoldFailed", { count: entry.failed }));
  if (parts.length === 0) parts.push(t("cockpitFoldThinking"));
  return parts.join(" · ");
}

/**
 * Stands in for the work of a finished turn, so the conversation reads as
 * prompts and final answers (Joscha 09.10.2026). Opening it shows every step
 * in its original place below.
 */
function FoldRow({
  entry,
  onToggle,
}: {
  entry: CockpitFoldEntry;
  onToggle: (key: string) => void;
}) {
  const { t } = useI18n();
  const label = foldLabel(entry, t);
  const warning = entry.warning && <span aria-hidden="true">⚠</span>;
  return (
    <div
      className={styles.foldRow}
      data-cockpit-entry-key={entry.key}
      data-entry-kind="fold"
    >
      {entry.canExpand === false ? (
        <span className={styles.foldNotice} data-warning={entry.warning}>
          {warning}
          {label}
        </span>
      ) : (
        <ButtonBase
          aria-expanded={entry.expanded}
          className={styles.foldToggle}
          data-warning={entry.warning}
          onClick={() => onToggle(entry.key)}
          title={entry.expanded ? t("cockpitFoldHide") : t("cockpitFoldShow")}
          type="button"
        >
          <PcIcon name="chevron-down" />
          {warning}
          <span>{label}</span>
        </ButtonBase>
      )}
    </div>
  );
}

const TranscriptEntry = memo(function TranscriptEntry({
  entry,
  locale,
  onToggleFold,
  sessionWorking,
  waiting,
  showAssistantIdentity,
  provider,
  sessionModel,
  basePath,
  projectId,
  sessionId,
  onVisualizationToggle,
  visualizationsEnabled,
}: {
  entry: CockpitDisplayEntry;
  locale: string;
  onToggleFold: (key: string) => void;
  sessionWorking: boolean;
  waiting: boolean;
  showAssistantIdentity: boolean;
  provider?: string;
  sessionModel?: string;
  basePath: string;
  projectId: string;
  sessionId: string;
  onVisualizationToggle: () => void;
  visualizationsEnabled: boolean;
}) {
  const { t } = useI18n();
  if (entry.kind === "fold") {
    return <FoldRow entry={entry} onToggle={onToggleFold} />;
  }
  if (entry.kind === "live") {
    return (
      <CockpitLiveBlock
        entry={entry}
        onToggle={onToggleFold}
        working={sessionWorking}
        waiting={waiting}
      />
    );
  }
  const time = entryTime(entry.timestamp, locale);
  if (entry.kind === "boundary") {
    if (entry.subtype === "error" || entry.subtype === "warning") {
      return (
        <p
          className={contentStyles.providerNotice}
          data-cockpit-entry-key={entry.key}
          data-severity={entry.subtype}
        >
          {entry.content}
        </p>
      );
    }
    return (
      <div className={entryStyles.boundary} data-cockpit-entry-key={entry.key}>
        <span aria-hidden="true" />
        <span>
          {entry.subtype === "compact_boundary"
            ? t("cockpitSessionBoundaryCompact")
            : t("cockpitSessionBoundaryStatus")}
        </span>
        <span aria-hidden="true" />
      </div>
    );
  }

  if (entry.kind === "user") {
    return (
      <article
        aria-label={t("cockpitSessionUser")}
        className={entryStyles.userEntry}
        data-cockpit-entry-key={entry.key}
        data-entry-kind="user"
      >
        <div className={entryStyles.userBubble}>
          {entry.text && (
            <div className={entryStyles.userText}>{entry.text}</div>
          )}
          {entry.attachments && entry.attachments.length > 0 && (
            <ul
              aria-label={t("cockpitSessionAttachments")}
              className={entryStyles.userAttachments}
            >
              {entry.attachments.map((file, index) => (
                <li key={`${file.name}\0${index}`}>
                  <span>{file.name}</span>
                  <small>{file.size}</small>
                </li>
              ))}
            </ul>
          )}
        </div>
        {entry.text && (
          <footer className={entryStyles.entryFooter}>
            <CockpitCopyResponseButton text={entry.text} target="prompt" />
          </footer>
        )}
      </article>
    );
  }

  if (entry.kind === "tool") {
    return (
      <CockpitToolCall
        entry={entry}
        sessionWorking={sessionWorking}
        waiting={waiting}
        time={time}
      />
    );
  }

  // Thinking without an answer yet is one quiet line, not an answer card.
  // Both shapes share one element tree, so thinking the reader opened stays
  // open when the answer starts to stream below it.
  const thinkingOnly = entry.text.length === 0 && entry.thinking.length > 0;
  const brand = cockpitProviderBrand(provider);
  const model = showAssistantIdentity
    ? (entry.model ?? sessionModel)
    : undefined;
  return (
    <article
      className={
        thinkingOnly ? entryStyles.thinkingEntry : entryStyles.assistantEntry
      }
      data-cockpit-entry-key={entry.key}
      data-entry-kind="assistant"
    >
      {showAssistantIdentity && (
        <header className={entryStyles.assistantIdentity}>
          {brand ? (
            <CockpitProviderLogo brand={brand} />
          ) : (
            <PcIcon name="smart-toy" size="var(--pc-ic-xs)" />
          )}
          <strong>
            {model
              ? cockpitModelName(model)
              : brand
                ? cockpitProviderBrandName(brand)
                : (provider ?? t("cockpitSessionAssistant"))}
          </strong>
        </header>
      )}
      <AssistantContent
        entry={entry}
        basePath={basePath}
        projectId={projectId}
        sessionId={sessionId}
        onVisualizationToggle={onVisualizationToggle}
        visualizationsEnabled={visualizationsEnabled}
      />
      {entry.isStreaming && !thinkingOnly && (
        <span className={entryStyles.streamingLabel}>
          {t("cockpitSessionStreaming")}
        </span>
      )}
      {entry.spokenText && !entry.isStreaming && (
        <footer className={entryStyles.entryFooter}>
          <CockpitCopyResponseButton text={entry.spokenText} />
          <CockpitReadAloudButton id={entry.key} text={entry.spokenText} />
        </footer>
      )}
    </article>
  );
});

export function CockpitSessionDetail({
  basePath,
  nextSession,
  studio,
  onWorkingElsewhereChange,
  projectId,
  projectPath,
  renameSession,
  selfLabel,
  sessionId,
  shellKind,
}: CockpitSessionDetailProps) {
  const { locale, t } = useI18n();
  const runtime = useCurrentSourceRuntime();
  const { settings } = useServerSettings();
  const visualizationsEnabled =
    settings?.agentContextHints?.cockpitVisualizations === true;
  const openDrawer = useCockpitDrawerOpener();
  // Files dropped anywhere on the session go to the composer, not only on
  // the input itself (Joscha 26.09.2026).
  const attachFilesRef = useRef<((files: File[]) => void) | null>(null);
  const sessionDrop = useCockpitAttachmentDropTarget((files) =>
    attachFilesRef.current?.(files),
  );
  const { onPaste: _pasteStaysWithComposer, ...sessionDropHandlers } =
    sessionDrop.handlers;
  const navigation = useMemo(
    () => createCockpitNavigation(basePath),
    [basePath],
  );
  const detail = useCockpitSessionDetail(projectId, sessionId);
  useCockpitSessionRead(detail);
  const navigate = useNavigate();
  const location = useLocation();
  const actualSessionId = detail.composer.actualSessionId;
  // A new session starts under a temporary id; once the provider reports the
  // real one, the address follows it so a reload finds the session again.
  useEffect(() => {
    if (!actualSessionId || actualSessionId === sessionId) return;
    void navigate(navigation.session(projectId, actualSessionId), {
      replace: true,
      state: location.state,
    });
  }, [
    actualSessionId,
    location.state,
    navigate,
    navigation,
    projectId,
    sessionId,
  ]);
  const deferredEntries = useDeferredValue(detail.entries);
  const interactionKey = JSON.stringify([
    runtime.sourceKey,
    projectId,
    sessionId,
  ]);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLElement>(null);
  const followingRef = useRef(true);
  const prependRef = useRef<{
    /** First real visible row; its position is restored after the prepend. */
    anchorKey: string;
    anchorRowKey: string;
    /**
     * Canonical entries before the anchor when the request started. Only a
     * prepend raises it: live rows land after it, and folding changes visible
     * rows, not canonical ones.
     */
    anchorIndex: number;
    anchorTop: number | null;
    projectId: string;
    sessionId: string;
    sourceKey: string;
    scrollHeight: number;
  } | null>(null);
  const [following, setFollowing] = useState(true);
  const [pinnedEntryKey, setPinnedEntryKey] = useState<string | null>(null);
  const [expandedFoldKeys, setExpandedFoldKeys] = useState<ReadonlySet<string>>(
    () => new Set(),
  );
  const [latestTurnHeldOpen, setLatestTurnHeldOpen] = useState(false);

  const hasEntries = detail.entries.length > 0;
  const state = deriveCockpitSessionState({
    transport:
      shellKind === "empty" && detail.loading && !hasEntries
        ? "loading"
        : shellKind,
    loadError: detail.error !== null,
    owner: detail.status.owner,
    processState: detail.processState,
    updatesConnected: detail.sessionUpdatesConnected,
    updatesResubscribing: detail.sessionUpdatesResubscribing,
    workingElsewhere: detail.workingElsewhere,
  });
  const sessionWorking =
    state === "active" ||
    state === "external" ||
    detail.processState !== "idle";
  const runtimeStatus = useProviderRuntimeStatusForSession(
    actualSessionId ?? sessionId,
  );
  const suggestHandoff = cockpitHandoffSuggestion({
    runtime: runtimeStatus,
    contextPercent: cockpitContextUsage(detail.session?.contextUsage, locale)
      ?.percent,
  });
  // Completion uses the same transcript snapshot as the idle state, so an
  // older deferred tail cannot briefly be classified as unfinished.
  const transcriptEntries = sessionWorking
    ? selectCockpitTranscriptSnapshot(detail.entries, deferredEntries)
    : detail.entries;
  const autoReadAloud = useCockpitAutoReadAloud({
    aborted: detail.latestTurnAborted,
    actualSessionId,
    entries: detail.entries,
    loaded: !detail.loading,
    sessionId,
    working: sessionWorking,
    workingElsewhere: detail.workingElsewhere,
  });
  const { skipTurn: skipAutoReadTurn } = autoReadAloud;
  const ownModelOnly = useCockpitOwnModelOnly(
    actualSessionId ?? sessionId,
    detail.session?.ownModelOnly,
  );
  const attentionStop = detail.attention.stop;
  // A turn the user stops has no final answer to read.
  const stopTurn = useCallback(() => {
    skipAutoReadTurn();
    return attentionStop();
  }, [attentionStop, skipAutoReadTurn]);

  // A turn that ends while the reader is scrolled up into its steps stays
  // open until they return to the end, so the text under them does not
  // vanish mid-read. The next turn releases it as well.
  const wasWorkingRef = useRef(sessionWorking);
  // Hold it in the completion render itself. Waiting for the layout effect
  // would first unmount the open tools, losing their local inspection state.
  const holdFinishedTurn =
    latestTurnHeldOpen ||
    (wasWorkingRef.current && !sessionWorking && !followingRef.current);
  useLayoutEffect(() => {
    if (wasWorkingRef.current && !sessionWorking && !followingRef.current) {
      setLatestTurnHeldOpen(true);
    }
    wasWorkingRef.current = sessionWorking;
  }, [sessionWorking]);
  useEffect(() => {
    if (following || sessionWorking) setLatestTurnHeldOpen(false);
  }, [following, sessionWorking]);

  const inputRequest = detail.attention.request;
  const waitingForInput =
    detail.processState === "waiting-input" || inputRequest !== null;
  const { visibleEntries, firstAnswers, waitingTools, liveTools } = useMemo(
    () =>
      foldCockpitTurns(transcriptEntries, {
        expandedFoldKeys,
        latestTurnOpen: sessionWorking || holdFinishedTurn,
        inputRequest,
        waitingForInput,
      }),
    [
      expandedFoldKeys,
      holdFinishedTurn,
      inputRequest,
      sessionWorking,
      transcriptEntries,
      waitingForInput,
    ],
  );

  const holdTranscriptPosition = useCallback(() => {
    followingRef.current = false;
    setFollowing(false);
  }, []);

  // Opening or closing a fold keeps that row where it is instead of
  // following the end; scrolling back down resumes following. Closing one
  // can leave the reader at the end without any scroll event, so the end is
  // checked once the change has painted.
  const toggleFold = useCallback(
    (key: string) => {
      holdTranscriptPosition();
      setExpandedFoldKeys((previous) => {
        const next = new Set(previous);
        if (!next.delete(key)) {
          if (key.endsWith(COCKPIT_LIVE_KEY)) {
            for (const savedKey of next) {
              if (savedKey.endsWith(COCKPIT_LIVE_KEY)) next.delete(savedKey);
            }
          }
          next.add(key);
        }
        return next;
      });
      if (typeof requestAnimationFrame !== "function") return;
      requestAnimationFrame(() => {
        const container = scrollRef.current;
        if (
          !container ||
          container.scrollHeight -
            container.scrollTop -
            container.clientHeight >=
            72
        ) {
          return;
        }
        followingRef.current = true;
        setFollowing(true);
      });
    },
    [holdTranscriptPosition],
  );

  const provider = detail.session?.provider;
  const sessionModel = detail.session?.model;
  const renderTranscriptEntry = useCallback(
    (entry: CockpitDisplayEntry) => (
      <TranscriptEntry
        entry={entry}
        locale={locale}
        onToggleFold={toggleFold}
        sessionWorking={
          sessionWorking &&
          (entry.kind === "live" ||
            (entry.kind === "tool" && liveTools.has(entry)))
        }
        waiting={
          entry.kind === "live"
            ? waitingForInput
            : entry.kind === "tool" && waitingTools.has(entry)
        }
        showAssistantIdentity={firstAnswers.has(entry.key)}
        provider={provider}
        sessionModel={sessionModel}
        basePath={basePath}
        projectId={projectId}
        sessionId={actualSessionId ?? sessionId}
        onVisualizationToggle={holdTranscriptPosition}
        visualizationsEnabled={visualizationsEnabled}
      />
    ),
    [
      locale,
      sessionWorking,
      firstAnswers,
      liveTools,
      waitingTools,
      waitingForInput,
      provider,
      sessionModel,
      toggleFold,
      basePath,
      projectId,
      actualSessionId,
      sessionId,
      holdTranscriptPosition,
      visualizationsEnabled,
    ],
  );

  // biome-ignore lint/correctness/useExhaustiveDependencies: A source/session identity change resets local interaction state.
  useLayoutEffect(() => {
    prependRef.current = null;
    headerRef.current?.removeAttribute("data-scrolled");
    followingRef.current = true;
    setFollowing(true);
    setPinnedEntryKey(null);
    setExpandedFoldKeys(new Set());
    setLatestTurnHeldOpen(false);
  }, [interactionKey]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: Folding changes DOM geometry without changing canonical entries.
  useLayoutEffect(() => {
    const container = scrollRef.current;
    if (!container) return;
    const prepend = prependRef.current;
    if (prepend) {
      if (
        prepend.sourceKey !== runtime.sourceKey ||
        prepend.projectId !== projectId ||
        prepend.sessionId !== sessionId
      ) {
        prependRef.current = null;
        setPinnedEntryKey(null);
      } else {
        const entriesBeforeAnchor = countEntriesBeforeCockpitScrollAnchor(
          prepend.anchorKey,
          transcriptEntries,
        );
        if (entriesBeforeAnchor === null) {
          prependRef.current = null;
          setPinnedEntryKey(null);
        } else if (entriesBeforeAnchor > prepend.anchorIndex) {
          const anchorElement = findTranscriptEntryElement(
            container,
            prepend.anchorRowKey,
          );
          const anchorTop = anchorElement?.getBoundingClientRect().top;
          container.scrollTop +=
            prepend.anchorTop !== null && anchorTop !== undefined
              ? anchorTop - prepend.anchorTop
              : container.scrollHeight - prepend.scrollHeight;
          prependRef.current = null;
          const releasePinnedEntry = () => setPinnedEntryKey(null);
          if (typeof requestAnimationFrame === "function") {
            requestAnimationFrame(releasePinnedEntry);
          } else {
            releasePinnedEntry();
          }
          return;
        } else {
          // A live append is not an older-page insertion. Keep the marker until
          // the explicit history request settles, without moving the reader or
          // charging the appended height to a later history prepend.
          const anchorElement = findTranscriptEntryElement(
            container,
            prepend.anchorRowKey,
          );
          prepend.anchorTop =
            anchorElement?.getBoundingClientRect().top ?? prepend.anchorTop;
          prepend.scrollHeight = container.scrollHeight;
          return;
        }
      }
    }
    if (followingRef.current) {
      container.scrollTop = container.scrollHeight;
    }
  }, [
    projectId,
    runtime.sourceKey,
    sessionId,
    transcriptEntries,
    visibleEntries,
  ]);

  const outgoingCount = detail.outgoing.length;
  const workingElsewhere = state === "external";
  useEffect(() => {
    if (!onWorkingElsewhereChange) return;
    onWorkingElsewhereChange(sessionId, workingElsewhere);
    return () => onWorkingElsewhereChange(sessionId, false);
  }, [onWorkingElsewhereChange, sessionId, workingElsewhere]);
  // Queued prompts can appear without a new transcript entry.
  useLayoutEffect(() => {
    const container = scrollRef.current;
    if (outgoingCount > 0 && container && followingRef.current) {
      container.scrollTop = container.scrollHeight;
    }
  }, [outgoingCount]);

  // The phone shell measures its visible height after the first paint, so
  // the transcript can shrink after it was scrolled to the end; a reader who
  // follows the end keeps following it through such resizes.
  useEffect(() => {
    const container = scrollRef.current;
    if (!container || typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      if (followingRef.current) container.scrollTop = container.scrollHeight;
    });
    observer.observe(container);
    const inner = container.firstElementChild;
    if (inner) observer.observe(inner);
    return () => observer.disconnect();
  }, []);

  const lastScrollTopRef = useRef(0);
  const updateFollowing = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    const distance =
      container.scrollHeight - container.scrollTop - container.clientHeight;
    headerRef.current?.toggleAttribute(
      "data-scrolled",
      container.scrollTop > 0,
    );
    const movedUp = container.scrollTop < lastScrollTopRef.current;
    lastScrollTopRef.current = container.scrollTop;
    // Any step up from the end leaves it, however small. One wheel or touch
    // frame moves less than the near-end band, and while a turn streams the
    // next update would pull the reader back before they get past it. A
    // shrinking transcript also lowers scrollTop, but leaves it at the end.
    const next = movedUp && distance > 1 ? false : distance < 72;
    if (next === followingRef.current) return;
    followingRef.current = next;
    setFollowing(next);
  }, []);

  const followLatest = useCallback(() => {
    const container = scrollRef.current;
    if (!container) return;
    followingRef.current = true;
    setFollowing(true);
    container.scrollTop = container.scrollHeight;
  }, []);

  const loadOlder = useCallback(async () => {
    const container = scrollRef.current;
    // A fold row stands for its turn and can change with it, so the
    // position anchor is the first real row.
    const anchorRow =
      visibleEntries.find((entry) => !isCockpitFoldControl(entry)) ??
      visibleEntries.find((entry) => entry.kind === "live");
    const anchorKey =
      anchorRow?.kind === "live" ? anchorRow.anchorKey : anchorRow?.key;
    const anchorRowKey = anchorRow?.key;
    const anchorIndex = anchorKey
      ? countEntriesBeforeCockpitScrollAnchor(anchorKey, transcriptEntries)
      : null;
    if (container && anchorKey && anchorRowKey && anchorIndex !== null) {
      const anchorElement = findTranscriptEntryElement(container, anchorRowKey);
      prependRef.current = {
        anchorKey,
        anchorRowKey,
        anchorIndex,
        anchorTop: anchorElement?.getBoundingClientRect().top ?? null,
        projectId,
        sessionId,
        sourceKey: runtime.sourceKey,
        scrollHeight: container.scrollHeight,
      };
      setPinnedEntryKey(anchorRowKey);
    }
    await detail.loadOlderMessages();
    const marker = prependRef.current;
    if (!marker) return;
    const clearSettledMarker = () => {
      if (prependRef.current !== marker) return;
      prependRef.current = null;
      setPinnedEntryKey(null);
    };
    if (typeof requestAnimationFrame === "function") {
      requestAnimationFrame(clearSettledMarker);
    } else {
      clearSettledMarker();
    }
  }, [
    detail.loadOlderMessages,
    projectId,
    runtime.sourceKey,
    sessionId,
    transcriptEntries,
    visibleEntries,
  ]);

  const title =
    cockpitSessionTitle(detail.session) || t("cockpitSessionTitleFallback");
  const projectName =
    detail.session?.projectName?.trim() ||
    projectLabelFromId(projectId) ||
    t("cockpitUnknownProject");
  const classicHref = navigation.classicSession(projectId, sessionId);

  return (
    <article
      {...sessionDropHandlers}
      aria-labelledby="cockpit-session-title"
      className={styles.root}
      data-dragging-files={sessionDrop.draggingFiles || undefined}
    >
      <header className={styles.sessionHeader} ref={headerRef}>
        {openDrawer ? (
          <ButtonBase
            aria-haspopup="dialog"
            aria-label={t("cockpitMenuOpen")}
            className={styles.drawerButton}
            data-cockpit-drawer-opener=""
            onClick={openDrawer}
            title={t("cockpitMenuOpen")}
          >
            <PcIcon name="menu-short" size="var(--pc-ic-lg)" />
          </ButtonBase>
        ) : (
          <Link
            aria-label={t("cockpitSessionBack")}
            className={styles.drawerButton}
            to={navigation.cockpit}
          >
            <PcIcon name="arrow-back" size="var(--pc-ic-lg)" />
          </Link>
        )}
        <div className={styles.titleGroup}>
          <span aria-live="polite">
            <CockpitStatusLed
              label={sessionStateLabel(state, t)}
              tone={cockpitLedToneForState(state)}
            />
          </span>
          <div className={styles.titleStack}>
            <span className={styles.projectName} title={projectName}>
              {projectName}
            </span>
            <h2
              className={styles.title}
              id="cockpit-session-title"
              title={title}
            >
              {ownModelOnly.enabled && (
                <span
                  aria-label={t("cockpitOwnModelBadge")}
                  className={styles.ownModelBadge}
                  data-cockpit-own-model=""
                  role="img"
                  title={t("cockpitOwnModelBadge")}
                >
                  <PcIcon name="person" size="1em" />
                </span>
              )}
              {title}
            </h2>
          </div>
        </div>
        <div className={styles.sessionActions}>
          <div className={styles.infoAction}>
            <CockpitSessionInfo
              studio={studio}
              onRename={
                renameSession && detail.session
                  ? async (next) => {
                      const renamed = await renameSession(
                        actualSessionId ?? sessionId,
                        next,
                      );
                      if (renamed) detail.setSessionTitle(next);
                      return renamed;
                    }
                  : undefined
              }
              projectId={projectId}
              projectPath={
                projectPath || cockpitProjectPathFromId(projectId) || null
              }
              selfLabel={selfLabel}
              session={detail.session}
              sessionId={actualSessionId ?? sessionId}
              processId={
                detail.status.owner === "self"
                  ? detail.status.processId
                  : undefined
              }
              title={title}
            />
          </div>
          <div className={styles.rightActions}>
            {nextSession && (
              <Link
                aria-label={t("cockpitNowNextTitle", {
                  name: nextSession.title || t("cockpitUntitledSession"),
                })}
                className={`${styles.newSessionButton} ${styles.nextButton}`}
                title={t("cockpitNowNextTitle", {
                  name: nextSession.title || t("cockpitUntitledSession"),
                })}
                to={nextSession.href}
              >
                {studio && <span>{t("cockpitNowNext")}</span>}
                <PcIcon name="chevron-right" size="var(--pc-ic-lg)" />
              </Link>
            )}
            <Link
              aria-keyshortcuts="N"
              aria-label={t("sidebarNewSession")}
              className={styles.newSessionButton}
              title={t("sidebarNewSession")}
              to={navigation.newSessionIn(projectId)}
            >
              <PcIcon name="new-chat" size="var(--pc-ic-lg)" />
            </Link>
            <CockpitQuickActions
              autoReadAloud={autoReadAloud}
              ownModelOnly={ownModelOnly}
              basePath={basePath}
              classicHref={classicHref}
              busy={
                state === "active" ||
                state === "external" ||
                state === "waiting" ||
                detail.processState !== "idle"
              }
              entries={detail.entries}
              port={detail.composer}
              projectId={projectId}
              sessionId={sessionId}
              sessionTitle={title}
              suggestHandoff={suggestHandoff}
            />
          </div>
        </div>
      </header>

      {detail.error && hasEntries && (
        <div className={styles.inlineError} role="status">
          <span>{t("cockpitSessionLoadErrorRetained")}</span>
          <Button
            variant="outline"
            size="large"
            touchTarget="large"
            onClick={detail.reloadSession}
            type="button"
          >
            {t("cockpitSessionRetry")}
          </Button>
        </div>
      )}

      <div className={styles.transcriptArea}>
        <div
          aria-busy={detail.loading || detail.loadingOlder}
          aria-label={t("cockpitSessionTranscriptAria")}
          className={styles.transcript}
          onScroll={updateFollowing}
          role="region"
          ref={scrollRef}
        >
          <CockpitTranscriptWindow
            afterRows={detail.outgoing.map((entry) => (
              <OutgoingEntry entry={entry} key={entry.key} locale={locale} />
            ))}
            beforeRows={
              <>
                {detail.restoredFromSnapshot && detail.loading && (
                  <p className={styles.snapshotNote} role="status">
                    {t("cockpitSessionWarm")}
                  </p>
                )}
                {detail.hasOlderMessages && (
                  <Button
                    variant="outline"
                    size="large"
                    touchTarget="large"
                    className={styles.loadOlder}
                    disabled={detail.loadingOlder}
                    onClick={() => void loadOlder()}
                    type="button"
                  >
                    <PcIcon name="expand-less" />
                    {detail.loadingOlder
                      ? t("cockpitSessionLoadingOlder")
                      : t("cockpitSessionLoadOlder")}
                  </Button>
                )}

                {detail.loading && !hasEntries && (
                  <div className={styles.skeleton} role="status">
                    <span>{t("cockpitSessionLoading")}</span>
                    <i />
                    <i />
                    <i />
                  </div>
                )}

                {detail.error && !hasEntries && !detail.loading && (
                  <section className={styles.emptyState} role="alert">
                    <h3>{t("cockpitSessionLoadErrorTitle")}</h3>
                    <p>{t("cockpitSessionLoadErrorBody")}</p>
                    <Button
                      variant="outline"
                      size="large"
                      touchTarget="large"
                      onClick={detail.reloadSession}
                      type="button"
                    >
                      {t("cockpitSessionRetry")}
                    </Button>
                  </section>
                )}

                {/* A new session accepted through `session-creations` may still
                  wait for a worker or fail to start; say so instead of an
                  empty conversation (same notice as the classic page). */}
                {!hasEntries && detail.session?.creation && (
                  <SessionCreationNotice
                    creation={detail.session.creation}
                    onRefresh={detail.refreshSessionMetadata}
                    prompt={detail.session.initialPrompt}
                    transportStatus={runtime.transport.status}
                  />
                )}

                {!detail.loading &&
                  !detail.error &&
                  !hasEntries &&
                  !isSessionCreationPending(detail.session?.creation) && (
                    <section className={styles.emptyState} role="status">
                      <h3>{t("cockpitSessionEmptyTitle")}</h3>
                      <p>{t("cockpitSessionEmptyBody")}</p>
                    </section>
                  )}
              </>
            }
            entries={visibleEntries}
            following={following}
            key={`${interactionKey}:transcript`}
            pinnedEntryKey={pinnedEntryKey}
            renderEntry={renderTranscriptEntry}
          />
        </div>

        {/* Anchored to the transcript's own bottom edge, so it always sits just
          above the composer however tall the composer grows (Joscha
          01.12.2026: it used to float over an expanded draft). An arrow says
          enough; the name stays as tooltip and accessible label. */}
        {!following && hasEntries && (
          <ButtonBase
            aria-label={t("cockpitSessionGoLatest")}
            className={styles.followButton}
            onClick={followLatest}
            title={t("cockpitSessionGoLatest")}
          >
            <span className={styles.followDesktop}>
              <PcIcon name="arrow-downward" size="var(--pc-ic-lg)" />
            </span>
            <span className={styles.followMobile}>
              <PcIcon name="chevron-down" size="var(--pc-ic-lg)" />
            </span>
          </ButtonBase>
        )}
      </div>

      {detail.attention.request && (
        <CockpitAttentionCard
          key={`${interactionKey}:${detail.attention.request.id}`}
          request={detail.attention.request}
          respond={detail.attention.respond}
        />
      )}

      {(state === "active" ||
        workingElsewhere ||
        detail.attention.interruptible) && (
        <CockpitWorkingStatus
          entries={transcriptEntries}
          state={state}
          stateLabel={sessionStateLabel(state, t)}
          action={
            <CockpitStopButton
              interruptible={detail.attention.interruptible}
              key={JSON.stringify([
                interactionKey,
                detail.status.owner === "self" ? detail.status.processId : null,
              ])}
              stop={stopTurn}
            />
          }
        />
      )}

      <CockpitComposer
        dropTargetRef={attachFilesRef}
        openSession={(project, session) =>
          void navigate(navigation.session(project, session))
        }
        projectId={projectId}
        sessionId={sessionId}
        sessionPort={detail.composer}
      />

      <CockpitAttachmentDropCue
        label={t("cockpitComposerDropFiles")}
        visible={sessionDrop.draggingFiles}
      />
    </article>
  );
}

/**
 * When the session summary has no project name yet, the last path segment of
 * the encoded project path is a better header than a generic fallback.
 */
export function projectLabelFromId(projectId: string): string | undefined {
  const path = cockpitProjectPathFromId(projectId);
  return path ? cockpitProjectName(undefined, path) || undefined : undefined;
}
