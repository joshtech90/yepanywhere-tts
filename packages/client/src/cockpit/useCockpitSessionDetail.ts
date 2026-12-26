import { useEffect, useMemo, useRef } from "react";
import { useLocation } from "react-router-dom";
import type { RenderItem } from "@yep-anywhere/shared/transcript/items";
import { useCurrentSourceRuntime } from "../contexts/SourceRuntimeContext";
import { useSession } from "../hooks/useSession";
import { getSessionActivityUiState } from "../lib/sessionActivityUi";
import { buildSessionDetailRenderItems } from "../lib/sessionDetail/renderItems";
import { parseSessionNavigationState } from "../lib/sessionNavigationState";
import type { SessionMetadata, SessionStatus } from "../types";
import {
  useCockpitAttention,
  type CockpitAttentionPort,
} from "./useCockpitAttention";
import { useCockpitActivityClock } from "./useCockpitActivityClock";
import type { CockpitComposerSessionPort } from "./useCockpitComposer";
import {
  COCKPIT_FOREIGN_TOOL_MAX_AGE_MS,
  inspectCockpitLatestTurn,
  isCockpitSessionWorkingElsewhere,
} from "./core/activity";
import {
  createCockpitOutgoingEntries,
  createCockpitTranscriptEntries,
  type CockpitOutgoingEntry,
  type CockpitTranscriptEntry,
} from "./core/sessionDetail";

/** Tool output makes up most of a long chat; older turns load on scrolling up. */
const COCKPIT_TAIL_TURNS = 6;

export interface CockpitSessionDetailData {
  attention: CockpitAttentionPort;
  composer: CockpitComposerSessionPort;
  entries: CockpitTranscriptEntry[];
  error: Error | null;
  hasOlderMessages: boolean;
  loadOlderMessages: () => Promise<void>;
  /** The latest turn ended in an abort rather than an answer. */
  latestTurnAborted: boolean;
  /** Last live stream message, for marking what the reader saw as read. */
  lastStreamActivityAt?: string | null;
  loading: boolean;
  loadingOlder: boolean;
  /** Sent prompts the provider has not taken yet, in delivery order. */
  outgoing: CockpitOutgoingEntry[];
  processState: "idle" | "in-turn" | "waiting-input";
  reloadSession: () => void;
  /** Refetches only the session metadata (creation status), not the transcript. */
  refreshSessionMetadata: () => Promise<void>;
  restoredFromSnapshot: boolean;
  session: SessionMetadata | null;
  sessionUpdatesConnected: boolean;
  sessionUpdatesResubscribing: boolean;
  setSessionTitle: (customTitle: string) => void;
  status: SessionStatus;
  /** Another program is working in this session right now. */
  workingElsewhere: boolean;
}

/**
 * Composition boundary for the read-only Cockpit transcript. useSession owns
 * the canonical detail-store retain/release lifecycle, catch-up, pagination,
 * provider streams, and reconnect behavior; this hook only selects a quiet
 * presentation model from that existing state.
 */
export function useCockpitSessionDetail(
  projectId: string,
  sessionId: string,
): CockpitSessionDetailData {
  const runtime = useCurrentSourceRuntime();
  // A session the Cockpit just started carries its live process in the
  // navigation state, so the stream connects without waiting for REST.
  const location = useLocation();
  const { initialStatus } = parseSessionNavigationState(location.state);
  const detail = useSession(projectId, sessionId, initialStatus, undefined, {
    tailTurns: COCKPIT_TAIL_TURNS,
  });
  const previousRenderItemsRef = useRef<RenderItem[]>([]);
  const previousEntriesRef = useRef<CockpitTranscriptEntry[]>([]);
  const renderItems = useMemo(
    () =>
      buildSessionDetailRenderItems({
        messages: detail.messages,
        provider: detail.session?.provider,
        markdownAugments: detail.markdownAugments,
        transcriptDisplayObjects: detail.session?.transcriptDisplayObjects,
        previousRenderItems: previousRenderItemsRef.current,
        // The server marks every unanswered tool_use as orphaned when it reads
        // a transcript, including the one another program is running right
        // now. Keep the latest turn's calls pending here; the transcript row
        // decides from the session's working state whether it says "running"
        // or "no result".
        activeToolApproval: true,
      }),
    [
      detail.markdownAugments,
      detail.messages,
      detail.session?.provider,
      detail.session?.transcriptDisplayObjects,
    ],
  );
  const entries = useMemo(
    () =>
      createCockpitTranscriptEntries({
        previousEntries: previousEntriesRef.current,
        sourceKey: runtime.sourceKey,
        sessionId,
        renderItems,
      }),
    [renderItems, runtime.sourceKey, sessionId],
  );
  const outgoing = useMemo(
    () =>
      createCockpitOutgoingEntries({
        sourceKey: runtime.sourceKey,
        sessionId,
        pendingMessages: detail.pendingMessages,
        deferredMessages: detail.deferredMessages,
      }),
    [
      detail.deferredMessages,
      detail.pendingMessages,
      runtime.sourceKey,
      sessionId,
    ],
  );
  const owner = detail.status.owner;
  const latestTurn = useMemo(() => {
    const turn = inspectCockpitLatestTurn(renderItems);
    if (turn.settled || turn.openToolCallAt === null) return turn;
    // A provider may close a turn with only a completion message after an
    // unanswered call; the existing activity rules already recognise that.
    const { latestTurnCompleted } = getSessionActivityUiState({
      owner,
      processState: detail.processState,
      items: renderItems,
      messages: detail.messages,
    });
    return latestTurnCompleted ? { ...turn, settled: true } : turn;
  }, [detail.messages, detail.processState, owner, renderItems]);
  const now = useCockpitActivityClock((current) => {
    const openedAt = latestTurn.openToolCallAt;
    if (
      owner !== "none" ||
      detail.processState !== "idle" ||
      latestTurn.settled ||
      openedAt === null
    )
      return undefined;
    const becomesActiveAt = openedAt - 60_000;
    if (current < becomesActiveAt) return becomesActiveAt;
    const expiresAt = openedAt + COCKPIT_FOREIGN_TOOL_MAX_AGE_MS;
    return current < expiresAt ? expiresAt : undefined;
  });
  const workingElsewhere = isCockpitSessionWorkingElsewhere({
    owner,
    processState: detail.processState,
    latestTurn,
    now,
  });
  useEffect(() => {
    previousRenderItemsRef.current = renderItems;
    previousEntriesRef.current = entries;
  }, [entries, renderItems]);
  const attention = useCockpitAttention({
    pendingInputRequest: detail.pendingInputRequest,
    processState: detail.processState,
    setPendingInputRequest: detail.setPendingInputRequest,
    setProcessState: detail.setProcessState,
    setStatus: detail.setStatus,
    status: detail.status,
  });

  return {
    attention,
    composer: {
      actualSessionId: detail.actualSessionId,
      addPendingMessage: detail.addPendingMessage,
      isMessageDelivered: detail.isMessageDelivered,
      permissionMode: detail.permissionMode,
      processState: detail.processState,
      reconnectStream: detail.reconnectStream,
      removePendingMessage: detail.removePendingMessage,
      session: detail.session,
      setDeferredMessages: detail.setDeferredMessages,
      setProcessState: detail.setProcessState,
      setStatus: detail.setStatus,
      status: detail.status,
    },
    entries,
    error: detail.error,
    hasOlderMessages: detail.pagination?.hasOlderMessages === true,
    loadOlderMessages: detail.loadOlderMessages,
    latestTurnAborted: latestTurn.aborted === true,
    lastStreamActivityAt: detail.lastStreamActivityAt ?? null,
    loading: detail.loading,
    loadingOlder: detail.loadingOlder,
    outgoing,
    processState: detail.processState,
    reloadSession: detail.reloadSession,
    refreshSessionMetadata: detail.refreshSessionMetadata,
    restoredFromSnapshot: detail.restoredFromSnapshot,
    session: detail.session,
    sessionUpdatesConnected: detail.sessionUpdatesConnected,
    sessionUpdatesResubscribing: detail.sessionUpdatesResubscribing,
    setSessionTitle: (customTitle) =>
      detail.updateSession((current) =>
        current && current.customTitle !== customTitle
          ? { ...current, customTitle }
          : current,
      ),
    status: detail.status,
    workingElsewhere,
  };
}
