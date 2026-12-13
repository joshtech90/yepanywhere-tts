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

export type CockpitHandoffPhase = "idle" | "summarizing" | "starting" | "error";

export interface CockpitHandoff {
  phase: CockpitHandoffPhase;
  error: string | null;
  start: (choices: CockpitLaunchChoices) => Promise<void>;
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
  sourceTitle,
}: {
  basePath: string;
  entries: readonly CockpitTranscriptEntry[];
  port: CockpitComposerSessionPort;
  projectId: string;
  sourceTitle: string;
}): CockpitHandoff {
  const { t } = useI18n();
  const runtime = useCurrentSourceRuntime();
  const navigate = useNavigate();
  const [phase, setPhase] = useState<CockpitHandoffPhase>("idle");
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const [error, setError] = useState<string | null>(null);
  const choicesRef = useRef<CockpitLaunchChoices | null>(null);
  const sawTurnRef = useRef(false);
  // Keep the entire admitted intent. A retry must reuse both ID and payload.
  const unconfirmedRef = useRef<{
    sourceKey: string;
    projectId: string;
    request: CockpitSessionCreationRequest;
  } | null>(null);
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
    async (choices: CockpitLaunchChoices, message?: string) => {
      setPhase("starting");
      const { sourceKey, transport } = runtime;
      const options = {
        ...launchOptions(choices),
        ...(choices.supportsPermissionMode
          ? { mode: port.permissionMode }
          : {}),
      };
      let attempt = unconfirmedRef.current;
      try {
        let result: SessionCreationReceipt | undefined;
        if (
          attempt &&
          attempt.sourceKey === sourceKey &&
          attempt.projectId === projectId
        ) {
          const { requestId } = attempt.request;
          const saved = await transport
            .fetch<SessionCreationReceipt>(
              `/session-creations/${encodeURIComponent(requestId)}`,
            )
            .catch(() => null);
          if (saved?.requestId === requestId && saved.sessionId) result = saved;
          else if (
            JSON.stringify(options) !== JSON.stringify(attempt.request.options)
          ) {
            fail(t("cockpitHandoffUnconfirmed"));
            return;
          }
        } else {
          if (!message) return;
          attempt = {
            sourceKey,
            projectId,
            request: {
              requestId: generateUUID(),
              message,
              options,
              clientTimestamp: Date.now(),
            },
          };
          unconfirmedRef.current = attempt;
        }
        if (!mountedRef.current) return;
        result ??= await requestCockpitSessionCreation(
          transport,
          projectId,
          attempt.request,
        );
        unconfirmedRef.current = null;
        if (!mountedRef.current) return;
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
        if (isFinalCreationRefusal(error)) unconfirmedRef.current = null;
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
      const earlier = unconfirmedRef.current;
      if (
        earlier?.sourceKey === runtime.sourceKey &&
        earlier.projectId === projectId
      ) {
        setError(null);
        return create(choices);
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
    [create, fail, port, projectId, runtime.sourceKey, runtime.transport, t],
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
    void create(choices, message);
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

  return { phase, error, start, reset };
}
