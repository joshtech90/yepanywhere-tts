import type {
  ProviderName,
  SessionCreationReceipt,
} from "@yep-anywhere/shared";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useCurrentSourceRuntime } from "../contexts/SourceRuntimeContext";
import { useI18n } from "../i18n";
import { createSessionNavigationState } from "../lib/sessionNavigationState";
import { generateUUID } from "../lib/uuid";
import { sendCockpitDirectMessage } from "./cockpitSend";
import {
  buildCockpitHandoffMessage,
  buildCockpitResumeMessage,
  COCKPIT_HANDOFF_PROMPT,
  extractCockpitHandoffSummary,
} from "./core/handoff";
import { createCockpitNavigation } from "./core/navigation";
import {
  type CockpitSessionCreationRequest,
  isFinalCreationRefusal,
  requestCockpitSessionCreation,
} from "./core/sessionCreation";
import { type CockpitLaunchChoices, launchOptions } from "./core/newSession";
import type { CockpitTranscriptEntry } from "./core/sessionDetail";
import type { CockpitComposerSessionPort } from "./useCockpitComposer";

/** How long a finished turn may take to show its answer in the transcript. */
export const COCKPIT_HANDOFF_SUMMARY_WAIT_MS = 20_000;

type HandoffKind = "handoff" | "resume";

/** One admitted start; a retry must reuse both its ID and its payload. */
interface UnconfirmedStart {
  kind: HandoffKind;
  request: CockpitSessionCreationRequest;
}

/**
 * Starts whose reply was lost, by source session. Kept outside the component
 * so leaving and reopening the session cannot start a second one.
 */
const unconfirmedStarts = new Map<string, UnconfirmedStart>();

export type CockpitHandoffPhase = "idle" | "summarizing" | "starting" | "error";

export interface CockpitHandoff {
  phase: CockpitHandoffPhase;
  error: string | null;
  start: (choices: CockpitLaunchChoices) => Promise<void>;
  /** Takes over without a summary: the new session reads the old transcript. */
  resume: (choices: CockpitLaunchChoices) => Promise<void>;
  reset: () => void;
}

/**
 * Handoff to a new session: the current session writes its own summary on a
 * fixed prompt, then a new session in the same project starts with it. Every
 * step uses the composer's send path and the regular session start.
 */
export function useCockpitHandoff({
  basePath,
  entries,
  port,
  projectId,
  sessionId,
  sourceTitle,
}: {
  basePath: string;
  entries: readonly CockpitTranscriptEntry[];
  port: CockpitComposerSessionPort;
  projectId: string;
  sessionId: string;
  sourceTitle: string;
}): CockpitHandoff {
  const { t } = useI18n();
  const runtime = useCurrentSourceRuntime();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<CockpitHandoffPhase>("idle");
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const portRef = useRef(port);
  portRef.current = port;
  const [error, setError] = useState<string | null>(null);
  const choicesRef = useRef<CockpitLaunchChoices | null>(null);
  const sawTurnRef = useRef(false);
  const unconfirmedKey = [runtime.sourceKey, projectId, sessionId].join("\0");
  // Set before the first await so a second click cannot start a second run.
  const inFlightRef = useRef(false);
  const [waitExpired, setWaitExpired] = useState(false);
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fail = useCallback((message: string) => {
    inFlightRef.current = false;
    if (!mountedRef.current) return;
    setError(message);
    setPhase("error");
  }, []);

  const create = useCallback(
    async (
      choices: CockpitLaunchChoices,
      kind: HandoffKind,
      message?: string,
    ) => {
      setPhase("starting");
      const { transport } = runtime;
      const options = {
        ...launchOptions(choices),
        ...(choices.supportsPermissionMode
          ? { mode: port.permissionMode }
          : {}),
      };
      let attempt = unconfirmedStarts.get(unconfirmedKey);
      // A late reply must not drop a newer start of the same session.
      const settle = (settled: UnconfirmedStart | undefined) => {
        if (unconfirmedStarts.get(unconfirmedKey) === settled)
          unconfirmedStarts.delete(unconfirmedKey);
      };
      try {
        let result: SessionCreationReceipt | undefined;
        if (attempt) {
          const { requestId } = attempt.request;
          const saved = await transport
            .fetch<SessionCreationReceipt>(
              `/session-creations/${encodeURIComponent(requestId)}`,
            )
            .catch(() => null);
          if (saved?.requestId === requestId && saved.sessionId) result = saved;
          else if (
            attempt.kind !== kind ||
            JSON.stringify(options) !== JSON.stringify(attempt.request.options)
          ) {
            fail(t("cockpitHandoffUnconfirmed"));
            return;
          }
        } else {
          if (!message) return;
          attempt = {
            kind,
            request: {
              requestId: generateUUID(),
              message,
              options,
              clientTimestamp: Date.now(),
            },
          };
          unconfirmedStarts.set(unconfirmedKey, attempt);
        }
        if (!mountedRef.current) return;
        result ??= await requestCockpitSessionCreation(
          transport,
          projectId,
          attempt.request,
        );
        // Kept when the user left meanwhile: reopening then finds this session.
        if (!mountedRef.current) return;
        settle(attempt);
        const navigation = createCockpitNavigation(basePath);
        navigate(navigation.session(result.projectId, result.sessionId), {
          state: createSessionNavigationState({
            initialTitle: t("cockpitHandoffNewTitle", { title: sourceTitle }),
            initialModel: attempt.request.options.model ?? undefined,
            initialProvider:
              (result.provider as ProviderName | undefined) ??
              attempt.request.options.provider ??
              undefined,
          }),
        });
      } catch (error) {
        if (isFinalCreationRefusal(error)) settle(attempt);
        fail(
          error instanceof Error && error.message
            ? error.message
            : t("newSessionStartError"),
        );
      }
    },
    [
      basePath,
      fail,
      navigate,
      port.permissionMode,
      projectId,
      runtime,
      sourceTitle,
      t,
      unconfirmedKey,
    ],
  );

  const start = useCallback(
    async (choices: CockpitLaunchChoices) => {
      if (inFlightRef.current) return;
      // Never write into a transcript another program or a running turn owns.
      if (port.status.owner === "external" || port.processState !== "idle") {
        fail(t("cockpitQuickHandoffBusy"));
        return;
      }
      inFlightRef.current = true;
      if (unconfirmedStarts.has(unconfirmedKey)) {
        setError(null);
        return create(choices, "handoff");
      }
      choicesRef.current = choices;
      sawTurnRef.current = false;
      setWaitExpired(false);
      setError(null);
      setPhase("summarizing");
      const submittedAt = new Date().toISOString();
      const previousProcessState = port.processState;
      const { tempId } = port.addPendingMessage(
        COCKPIT_HANDOFF_PROMPT,
        undefined,
        submittedAt,
      );
      port.setProcessState("in-turn");
      try {
        await sendCockpitDirectMessage({
          transport: runtime.transport,
          projectId,
          port,
          text: COCKPIT_HANDOFF_PROMPT,
          tempId,
          submittedAt,
        });
      } catch (sendError) {
        port.removePendingMessage(tempId);
        port.setProcessState(previousProcessState);
        fail(
          t("cockpitHandoffSendFailed", {
            message:
              sendError instanceof Error
                ? sendError.message
                : String(sendError),
          }),
        );
      }
    },
    [create, fail, port, projectId, runtime.transport, t, unconfirmedKey],
  );

  const resume = useCallback(
    async (choices: CockpitLaunchChoices) => {
      if (inFlightRef.current) return;
      // Two sessions must not work on the same task at once.
      if (port.status.owner === "external" || port.processState !== "idle") {
        fail(t("cockpitQuickHandoffBusy"));
        return;
      }
      inFlightRef.current = true;
      setError(null);
      if (unconfirmedStarts.has(unconfirmedKey)) {
        return create(choices, "resume");
      }
      setPhase("starting");
      const source = await runtime.transport
        .fetch<{ transcriptPath: string | null }>(
          `/sessions/${encodeURIComponent(port.actualSessionId ?? sessionId)}/native-source`,
        )
        .catch(() => null);
      if (!mountedRef.current) return;
      // Another program may have taken the session over during the lookup.
      const current = portRef.current;
      if (
        current.status.owner === "external" ||
        current.processState !== "idle"
      ) {
        fail(t("cockpitQuickHandoffBusy"));
        return;
      }
      if (!source?.transcriptPath) {
        fail(t("cockpitResumeNoTranscript"));
        return;
      }
      await create(
        choices,
        "resume",
        buildCockpitResumeMessage({
          sourceTitle,
          transcriptPath: source.transcriptPath,
        }),
      );
    },
    [
      create,
      fail,
      port,
      runtime.transport,
      sessionId,
      sourceTitle,
      t,
      unconfirmedKey,
    ],
  );

  // The summary is ready once the turn that answers the prompt has ended.
  useEffect(() => {
    if (phase !== "summarizing") return;
    if (port.processState !== "idle") {
      sawTurnRef.current = true;
      return;
    }
    if (!sawTurnRef.current) {
      if (waitExpired) fail(t("cockpitHandoffNoSummary"));
      return;
    }
    const summary = extractCockpitHandoffSummary(entries);
    const choices = choicesRef.current;
    if (!summary || !choices) {
      // The process can report idle before the final transcript rows land.
      if (waitExpired) fail(t("cockpitHandoffNoSummary"));
      return;
    }
    const message = buildCockpitHandoffMessage({ summary, sourceTitle });
    void create(choices, "handoff", message);
  }, [
    create,
    entries,
    fail,
    phase,
    port.processState,
    sourceTitle,
    t,
    waitExpired,
  ]);

  const turnEnded = phase === "summarizing" && port.processState === "idle";
  useEffect(() => {
    if (!turnEnded) return;
    const timer = setTimeout(
      () => setWaitExpired(true),
      COCKPIT_HANDOFF_SUMMARY_WAIT_MS,
    );
    return () => clearTimeout(timer);
  }, [turnEnded]);

  const reset = useCallback(() => {
    // Once the new session is being created there is nothing left to cancel.
    if (phaseRef.current === "starting") return;
    inFlightRef.current = false;
    choicesRef.current = null;
    sawTurnRef.current = false;
    setWaitExpired(false);
    setError(null);
    setPhase("idle");
  }, []);

  return { phase, error, start, resume, reset };
}
