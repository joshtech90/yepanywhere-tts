import type { UploadedFile } from "@yep-anywhere/shared";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { isStaleSessionRedirect } from "../api/refusal";
import type { DeferredQueueMessage } from "../api/sessionApiTypes";
import { useCurrentSourceRuntime } from "../contexts/SourceRuntimeContext";
import {
  getAttachmentUploadProfile,
  useAttachmentUploadQuality,
} from "../hooks/useAttachmentUploadQuality";
import { useProviders } from "../hooks/useProviders";
import { useI18n } from "../i18n";
import { resolveSessionProviderCapabilities } from "../lib/providerCapabilities";
import {
  revokeAttachmentPreviewUrls,
  type ComposerUploadedAttachment,
} from "../lib/sessionComposerAttachments";
import { uploadComposerAttachmentFile } from "../lib/sessionComposerSubmission";
import type { PendingMessage } from "../lib/sessionDetail/userTurnEcho";
import {
  isCockpitProcessGone,
  resumeCockpitSession,
  sendCockpitDirectMessage,
  sendCockpitStaleHandoff,
} from "./cockpitSend";

/**
 * An upload that makes no progress this long is given up. The shared
 * transport waits indefinitely for a host that went to sleep; the attachment
 * then sat at 0% and blocked sending (Joscha 29.09.2026).
 */
export const COCKPIT_UPLOAD_STALL_MS = 30_000;
/** A send cleared its stored draft; a reopened composer may still show it. */
const COCKPIT_DRAFT_SENT_EVENT = "yep-cockpit-draft-sent";
const COCKPIT_DRAFT_DICTATED_EVENT = "yep-cockpit-draft-dictated";
import type { PermissionMode, SessionMetadata, SessionStatus } from "../types";
import {
  cockpitComposerDraftKey,
  type CockpitComposerAction,
  createCockpitSubmissionMetadata,
  deriveCockpitComposerActions,
  frequentCockpitPrompts,
  readCockpitComposerSessionDraft,
  readCockpitComposerDraft,
  readCockpitPromptHistory,
  rememberCockpitPrompt,
  removeCockpitPrompt,
  writeCockpitComposerDraft,
} from "./core/composer";

export interface CockpitComposerAttachment {
  id: string;
  file: File;
  name: string;
  size: number;
  progress: number;
  status: "uploading" | "ready" | "failed" | "cancelled";
  uploaded?: ComposerUploadedAttachment;
  error?: string;
}

export interface CockpitComposerSessionPort {
  actualSessionId: string;
  addPendingMessage: (
    content: string,
    attachments?: UploadedFile[],
    timestamp?: string,
  ) => { tempId: string };
  isMessageDelivered: (message: PendingMessage) => boolean;
  permissionMode: PermissionMode;
  processState: "idle" | "in-turn" | "waiting-input";
  reconnectStream: () => void;
  removePendingMessage: (tempId: string) => void;
  session: SessionMetadata | null;
  setDeferredMessages: (messages: DeferredQueueMessage[]) => void;
  setProcessState: (state: "idle" | "in-turn" | "waiting-input") => void;
  setStatus: (status: SessionStatus) => void;
  status: SessionStatus;
}

export function useCockpitComposer(
  projectId: string,
  sessionId: string,
  sessionPort: CockpitComposerSessionPort,
  openSession?: (projectId: string, sessionId: string) => void,
) {
  const runtime = useCurrentSourceRuntime();
  const { t } = useI18n();
  const { providers } = useProviders();
  const [attachmentQuality] = useAttachmentUploadQuality();
  const sessionProvider = sessionPort.session?.provider;
  const sessionModel = sessionPort.session?.model;
  const providerCapabilities = useMemo(
    () =>
      resolveSessionProviderCapabilities({
        providers,
        providerName: sessionProvider,
      }),
    [providers, sessionProvider],
  );
  const actions = deriveCockpitComposerActions({
    processState: sessionPort.processState,
    supportsSteering: providerCapabilities.generallySupportsSteering,
  });
  const draftKey = cockpitComposerDraftKey(
    runtime.sourceKey,
    projectId,
    sessionId,
  );
  const [draft, setDraftState] = useState(() =>
    readCockpitComposerSessionDraft(runtime.sourceKey, projectId, sessionId),
  );
  const draftRef = useRef(draft);
  const actualSessionIdRef = useRef(sessionPort.actualSessionId);
  actualSessionIdRef.current = sessionPort.actualSessionId;
  const draftRevisionRef = useRef(0);
  const restoredRevisionRef = useRef(0);
  const [attachments, setAttachments] = useState<CockpitComposerAttachment[]>(
    [],
  );
  const attachmentsRef = useRef<CockpitComposerAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const submittingRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [promptHistory, setPromptHistory] = useState(() =>
    readCockpitPromptHistory(runtime.sourceKey),
  );
  const typingStartedAtRef = useRef<string | null>(
    draft.trim() ? new Date().toISOString() : null,
  );
  const lastEditedAtRef = useRef<string | null>(typingStartedAtRef.current);
  const uploadsRef = useRef(new Map<string, AbortController>());
  const mountedRef = useRef(true);

  attachmentsRef.current = attachments;

  useEffect(() => {
    const restored = readCockpitComposerSessionDraft(
      runtime.sourceKey,
      projectId,
      sessionId,
    );
    draftRef.current = restored;
    draftRevisionRef.current += 1;
    restoredRevisionRef.current = draftRevisionRef.current;
    setDraftState(restored);
    typingStartedAtRef.current = restored.trim()
      ? new Date().toISOString()
      : null;
    lastEditedAtRef.current = typingStartedAtRef.current;
  }, [projectId, runtime.sourceKey, sessionId]);

  useEffect(() => {
    setPromptHistory(readCockpitPromptHistory(runtime.sourceKey));
  }, [runtime.sourceKey]);

  // Reopened while its send was still pending, this composer restored the
  // text being sent. Left untouched, it goes once that send is accepted, so
  // it cannot be sent a second time.
  useEffect(() => {
    const onSent = (event: Event) => {
      const sent = (event as CustomEvent<{ key: string; text: string }>).detail;
      if (
        sent?.key !== draftKey ||
        draftRef.current !== sent.text ||
        draftRevisionRef.current !== restoredRevisionRef.current
      ) {
        return;
      }
      draftRevisionRef.current += 1;
      draftRef.current = "";
      setDraftState("");
      typingStartedAtRef.current = null;
      lastEditedAtRef.current = null;
    };
    window.addEventListener(COCKPIT_DRAFT_SENT_EVENT, onSent);
    return () => window.removeEventListener(COCKPIT_DRAFT_SENT_EVENT, onSent);
  }, [draftKey]);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const controller of uploadsRef.current.values()) controller.abort();
      revokeAttachmentPreviewUrls(
        attachmentsRef.current.flatMap((attachment) =>
          attachment.uploaded ? [attachment.uploaded] : [],
        ),
      );
    };
  }, []);

  const setDraft = useCallback(
    (next: string, preserveError = false) => {
      const now = new Date().toISOString();
      if (next.trim()) {
        typingStartedAtRef.current ??= now;
        lastEditedAtRef.current = now;
      } else {
        typingStartedAtRef.current = null;
        lastEditedAtRef.current = null;
      }
      draftRevisionRef.current += 1;
      draftRef.current = next;
      setDraftState(next);
      writeCockpitComposerDraft(draftKey, next);
      if (!preserveError) setError(null);
    },
    [draftKey],
  );

  // The same session may have been reopened since the upload began.
  useEffect(() => {
    const onDictated = (event: Event) => {
      const draft = (event as CustomEvent<{ key: string; text: string }>)
        .detail;
      if (draft?.key === draftKey) setDraft(draft.text, true);
    };
    window.addEventListener(COCKPIT_DRAFT_DICTATED_EVENT, onDictated);
    return () =>
      window.removeEventListener(COCKPIT_DRAFT_DICTATED_EVENT, onDictated);
  }, [draftKey, setDraft]);

  const updateDetachedDraft = (update: (draft: string) => string) => {
    const key = cockpitComposerDraftKey(
      runtime.sourceKey,
      projectId,
      actualSessionIdRef.current || sessionId,
    );
    const text = update(
      readCockpitComposerDraft(key) || readCockpitComposerDraft(draftKey),
    );
    writeCockpitComposerDraft(key, text);
    // The provisional id's draft now lives under the real id.
    // Only once the copy is stored: a full storage quota fails silently.
    if (key !== draftKey && readCockpitComposerDraft(key) === text) {
      writeCockpitComposerDraft(draftKey, "");
    }
    window.dispatchEvent(
      new CustomEvent(COCKPIT_DRAFT_DICTATED_EVENT, {
        detail: { key, text },
      }),
    );
  };

  const startUpload = useCallback(
    (attachment: CockpitComposerAttachment) => {
      uploadsRef.current.get(attachment.id)?.abort();
      const controller = new AbortController();
      uploadsRef.current.set(attachment.id, controller);
      // Only the newest attempt of an attachment may change its state; a
      // retried or stalled upload that settles late is ignored.
      const isCurrent = () =>
        mountedRef.current &&
        uploadsRef.current.get(attachment.id) === controller;
      const update = (patch: Partial<CockpitComposerAttachment>) => {
        if (!isCurrent()) return;
        setAttachments((current) =>
          current.map((candidate) =>
            candidate.id === attachment.id
              ? { ...candidate, ...patch }
              : candidate,
          ),
        );
      };
      let stallTimer: ReturnType<typeof setTimeout> | undefined;
      // Armed only once bytes go to the host, so shrinking a large photo
      // first never counts as a stall.
      const armStallTimer = () => {
        clearTimeout(stallTimer);
        if (uploadsRef.current.get(attachment.id) !== controller) return;
        stallTimer = setTimeout(() => {
          if (uploadsRef.current.get(attachment.id) !== controller) return;
          // Fail right away: the shared transport may not settle at all
          // while the host sleeps.
          update({ status: "failed", error: t("cockpitUploadStalled") });
          uploadsRef.current.delete(attachment.id);
          controller.abort();
        }, COCKPIT_UPLOAD_STALL_MS);
      };
      const transport = runtime.transport;
      const watchedTransport: Pick<
        typeof transport,
        "upload" | "uploadStagedAttachment"
      > = {
        upload: (...args) => {
          armStallTimer();
          return transport.upload(...args);
        },
        uploadStagedAttachment: (...args) => {
          armStallTimer();
          return transport.uploadStagedAttachment(...args);
        },
      };
      update({ progress: 0, status: "uploading", error: undefined });
      void uploadComposerAttachmentFile({
        file: attachment.file,
        sourceTransport: watchedTransport,
        projectId,
        sessionId,
        imageProfile: getAttachmentUploadProfile(
          attachmentQuality,
          providers.find((p) => p.name === sessionProvider),
          sessionModel,
        ),
        signal: controller.signal,
        onProgress: (bytesUploaded, uploadFile) => {
          armStallTimer();
          update({
            progress: Math.round((bytesUploaded / uploadFile.size) * 100),
          });
        },
      })
        .then((uploaded) => {
          if (!isCurrent()) {
            // A superseded attempt still produced a file: free its preview.
            revokeAttachmentPreviewUrls([
              uploaded as ComposerUploadedAttachment,
            ]);
            return;
          }
          update({
            progress: 100,
            status: "ready",
            uploaded: uploaded as ComposerUploadedAttachment,
          });
        })
        .catch((uploadError: unknown) => {
          const cancelled = controller.signal.aborted;
          update({
            status: cancelled ? "cancelled" : "failed",
            error: cancelled
              ? undefined
              : uploadError instanceof Error
                ? uploadError.message
                : String(uploadError),
          });
        })
        .finally(() => {
          clearTimeout(stallTimer);
          if (uploadsRef.current.get(attachment.id) === controller) {
            uploadsRef.current.delete(attachment.id);
          }
        });
    },
    [
      attachmentQuality,
      projectId,
      providers,
      runtime.transport,
      sessionId,
      sessionModel,
      sessionProvider,
      t,
    ],
  );

  const attachFiles = useCallback(
    (files: File[]) => {
      for (const file of files) {
        const attachment: CockpitComposerAttachment = {
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
          file,
          name: file.name,
          size: file.size,
          progress: 0,
          status: "uploading",
        };
        setAttachments((current) => [...current, attachment]);
        startUpload(attachment);
      }
    },
    [startUpload],
  );

  const removeAttachment = useCallback((id: string) => {
    uploadsRef.current.get(id)?.abort();
    setAttachments((current) => {
      const removed = current.find((attachment) => attachment.id === id);
      if (removed?.uploaded) revokeAttachmentPreviewUrls([removed.uploaded]);
      return current.filter((attachment) => attachment.id !== id);
    });
  }, []);

  const retryAttachment = useCallback(
    (id: string) => {
      const attachment = attachments.find((candidate) => candidate.id === id);
      if (attachment) startUpload(attachment);
    },
    [attachments, startUpload],
  );

  const submit = useCallback(
    async (
      action: CockpitComposerAction = actions.primary,
      textOverride?: string,
    ) => {
      const submittedDraft = draftRef.current;
      const text = (textOverride ?? submittedDraft).trim();
      const uploaded = attachments.flatMap((attachment) =>
        attachment.status === "ready" && attachment.uploaded
          ? [attachment.uploaded]
          : [],
      );
      const submittedAttachmentIds = new Set(
        attachments.map((attachment) => attachment.id),
      );
      const submittedDraftRevision = draftRevisionRef.current;
      if ((!text && uploaded.length === 0) || submittingRef.current)
        return false;
      if (attachments.some((attachment) => attachment.status !== "ready")) {
        setError(t("sessionUploading"));
        return false;
      }

      submittingRef.current = true;
      setSubmitting(true);
      setError(null);
      const submittedAt = new Date().toISOString();
      const metadata = createCockpitSubmissionMetadata({
        action,
        typingStartedAt: typingStartedAtRef.current,
        lastEditedAt: lastEditedAtRef.current,
        submittedAt,
      });
      const tempId = `temp-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      let pendingId: string | null = null;
      let successor: { projectId: string; sessionId?: string } | null = null;
      const previousProcessState = sessionPort.processState;

      try {
        if (action === "queue") {
          let result: { deferredMessages?: DeferredQueueMessage[] } | null;
          try {
            result = await runtime.transport.fetch<{
              deferredMessages?: DeferredQueueMessage[];
            }>(`/sessions/${sessionPort.actualSessionId}/messages`, {
              method: "POST",
              body: JSON.stringify({
                message: text,
                mode: sessionPort.permissionMode,
                attachments: uploaded.length ? uploaded : undefined,
                tempId,
                deferred: true,
                clientTimestamp: Date.parse(submittedAt),
                messageMetadata: metadata,
              }),
            });
          } catch (queueError) {
            // No process means no turn to wait for: the message starts one.
            if (!isCockpitProcessGone(queueError, sessionPort)) {
              throw queueError;
            }
            result = null;
            await resumeCockpitSession({
              transport: runtime.transport,
              projectId,
              port: sessionPort,
              text,
              tempId,
              submittedAt,
              attachments: uploaded,
              messageMetadata: metadata,
            });
          }
          if (result) {
            sessionPort.setDeferredMessages(result.deferredMessages ?? []);
          }
        } else {
          pendingId = sessionPort.addPendingMessage(
            text,
            uploaded.length ? uploaded : undefined,
            submittedAt,
          ).tempId;
          sessionPort.setProcessState("in-turn");
          const send = {
            transport: runtime.transport,
            projectId,
            port: sessionPort,
            text,
            tempId: pendingId,
            submittedAt,
            attachments: uploaded,
            messageMetadata: metadata,
          };
          try {
            await sendCockpitDirectMessage(send);
          } catch (sendError) {
            // A lost reply does not undo a delivery the session already shows.
            const delivered = sessionPort.isMessageDelivered({
              tempId: pendingId,
              content: text,
              timestamp: submittedAt,
            });
            if (!delivered) {
              if (!isStaleSessionRedirect(sendError)) throw sendError;
              successor = await sendCockpitStaleHandoff(send);
              sessionPort.removePendingMessage(pendingId);
              sessionPort.setProcessState(previousProcessState);
            }
          }
        }

        rememberCockpitPrompt(runtime.sourceKey, text, submittedAt);
        setPromptHistory(readCockpitPromptHistory(runtime.sourceKey));
        if (draftRevisionRef.current === submittedDraftRevision) {
          // Another mount or tab may already own a newer persisted draft.
          if (readCockpitComposerDraft(draftKey) === submittedDraft) {
            writeCockpitComposerDraft(draftKey, "");
            window.dispatchEvent(
              new CustomEvent(COCKPIT_DRAFT_SENT_EVENT, {
                detail: { key: draftKey, text: submittedDraft },
              }),
            );
          }
          draftRef.current = "";
          setDraftState("");
          typingStartedAtRef.current = null;
          lastEditedAtRef.current = null;
        }
        revokeAttachmentPreviewUrls(uploaded);
        setAttachments((current) =>
          current.filter(
            (attachment) => !submittedAttachmentIds.has(attachment.id),
          ),
        );
        if (successor?.sessionId) {
          openSession?.(successor.projectId, successor.sessionId);
        }
        return true;
      } catch (submitError) {
        if (pendingId) sessionPort.removePendingMessage(pendingId);
        sessionPort.setProcessState(previousProcessState);
        const message =
          submitError instanceof Error
            ? submitError.message
            : String(submitError);
        setError(
          t(action === "queue" ? "sessionQueueFailed" : "sessionSendFailed", {
            message,
          }),
        );
        return false;
      } finally {
        submittingRef.current = false;
        setSubmitting(false);
      }
    },
    [
      actions.primary,
      attachments,
      draftKey,
      openSession,
      projectId,
      runtime.sourceKey,
      runtime.transport,
      sessionPort,
      t,
    ],
  );

  const removePrompt = useCallback(
    (text: string) => {
      setPromptHistory(removeCockpitPrompt(runtime.sourceKey, text));
    },
    [runtime.sourceKey],
  );

  return {
    actions,
    attachFiles,
    attachments,
    draft,
    error,
    frequentPrompts: frequentCockpitPrompts(promptHistory),
    promptHistory,
    removeAttachment,
    removePrompt,
    retryAttachment,
    setDraft,
    submit,
    submitting,
    updateDetachedDraft,
  };
}
