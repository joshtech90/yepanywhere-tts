import { CockpitMobileHeader } from "./CockpitMobileHeader";
import { Button, ButtonBase, IconButton } from "../components/ui/Button";
import { Spinner } from "../components/ui/Spinner";
import { Select, Textarea, TextInput } from "../components/ui/Field";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import type {
  ImagePreparationProfile,
  ProviderName,
  SessionCreationReceipt,
  StagedAttachmentRef,
} from "@yep-anywhere/shared";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { useLocation, useNavigate } from "react-router-dom";
import type { SessionOptions } from "../api/sessionApiTypes";
import type { ProjectQueueResponse } from "@yep-anywhere/shared";
import { useCurrentSourceRuntime } from "../contexts/SourceRuntimeContext";
import { isRequestDeadlineError } from "../api/requestDeadline";
import {
  getAttachmentUploadProfile,
  useAttachmentUploadQuality,
} from "../hooks/useAttachmentUploadQuality";
import { useModelSettings } from "../hooks/useModelSettings";
import { useProjects } from "../hooks/useProjects";
import { useProviders } from "../hooks/useProviders";
import { useServerSettings } from "../hooks/useServerSettings";
import { useI18n } from "../i18n";
import {
  revokeAttachmentPreviewUrls,
  toPersistedStagedAttachmentRef,
  type ComposerStagedAttachment,
} from "../lib/sessionComposerAttachments";
import { hasCoarsePointer } from "../lib/deviceDetection";
import { uploadComposerAttachmentFile } from "../lib/sessionComposerSubmission";
import { createSessionNavigationState } from "../lib/sessionNavigationState";
import type { SourceTransport } from "../lib/transport";
import { generateUUID } from "../lib/uuid";
import {
  CockpitAttachmentDropCue,
  useCockpitAttachmentDropTarget,
} from "./CockpitAttachmentDropTarget";
import { CockpitFolderPicker } from "./CockpitFolderPicker";
import styles from "./CockpitNewSession.module.css";
import runSettingsStyles from "./CockpitRunSettings.module.css";
import { useCockpitAppShare } from "./useCockpitAppShare";
import {
  CockpitProjectFavorites,
  useCockpitProjectFavoriteMenu,
  useCockpitProjectFavorites,
} from "./CockpitProjectFavorites";
import {
  CockpitAccountField,
  CockpitModelField,
  CockpitPermissionField,
  CockpitThinkingField,
} from "./CockpitRunSettings";
import { PcIcon } from "./pocketclot/PcIcon";
import { createCockpitNavigation } from "./core/navigation";
import {
  isFinalCreationRefusal,
  requestCockpitSessionCreation,
} from "./core/sessionCreation";
import {
  cockpitQueuedSessionRequest,
  initialLaunchSelection,
  launchableProviders,
  launchChoices,
  launchOptions,
  normalizeProjectPath,
  rememberLaunch,
  selectionForProvider,
  type CockpitLaunchSelection,
} from "./core/newSession";
import {
  addFavorite,
  defaultFavoriteLabel,
  findFavorite,
  projectForFolder,
  removeFavorite,
} from "./core/projectFavorites";
import { cockpitProjectName } from "./core/catalog";
import { COCKPIT_UPLOAD_STALL_MS } from "./useCockpitComposer";
import { insertDictation, useCockpitDictation } from "./useCockpitDictation";
import { CockpitDictationButton } from "./CockpitDictationButton";

function FolderIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M3.5 7.5h6l1.7 2H20.5v8.7a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8V7.5Z" />
    </svg>
  );
}

function StarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9L12 3Z" />
    </svg>
  );
}

const OTHER_FOLDER = "\0other";

/** A file picked for the first message; it uploads as a staged file at the start. */
interface CockpitNewSessionFile {
  id: string;
  file: File;
}

/**
 * One staged upload for the first message that gives up once no bytes have moved for
 * a while: the shared transport can wait forever on a sleeping host, and the
 * form would then stay at "Starting" with every button disabled.
 */
function uploadWithStallGuard(
  file: File,
  transport: SourceTransport,
  options: {
    batchId: string;
    imageProfile: ImagePreparationProfile;
    stalledMessage: string;
    onProgress: (percent: number) => void;
  },
): Promise<ComposerStagedAttachment> {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    // Armed only once bytes go to the host, so shrinking a photo first never
    // counts as a stall.
    const armStallTimer = () => {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => {
        controller.abort();
        reject(new Error(options.stalledMessage));
      }, COCKPIT_UPLOAD_STALL_MS);
    };
    uploadComposerAttachmentFile({
      file,
      sourceTransport: {
        upload: (...args) => {
          armStallTimer();
          return transport.upload(...args);
        },
        uploadStagedAttachment: (...args) => {
          armStallTimer();
          return transport.uploadStagedAttachment(...args);
        },
      },
      // Staged uploads ignore project and session: the files bind to the
      // session the creation request makes (upstream 085beaf0a retired the
      // empty "create first, upload after" route).
      projectId: "",
      sessionId: "",
      stagedBatchId: options.batchId,
      imageProfile: options.imageProfile,
      signal: controller.signal,
      onProgress: (bytesUploaded, uploadFile) => {
        armStallTimer();
        options.onProgress(
          Math.round((bytesUploaded / Math.max(uploadFile.size, 1)) * 100),
        );
      },
    })
      .then((uploaded) => {
        const attachment = uploaded as ComposerStagedAttachment;
        // A stalled attempt that still finishes only frees its preview.
        if (controller.signal.aborted) {
          revokeAttachmentPreviewUrls([attachment]);
          return;
        }
        resolve(attachment);
      }, reject)
      .finally(() => clearTimeout(stallTimer));
  });
}

/** Home prefixes shortened so the folder list stays readable on a phone. */
function shortPath(path: string): string {
  return path.replace(/^\/(?:home|Users)\/[^/]+(?=\/|$)/, "~");
}

export interface CockpitNewSessionProps {
  basePath: string;
  /** Project preselected from the link, e.g. "new session in this project". */
  projectId?: string | null;
}

export function CockpitNewSession({
  basePath,
  projectId,
}: CockpitNewSessionProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const runtime = useCurrentSourceRuntime();
  const navigation = useMemo(
    () => createCockpitNavigation(basePath),
    [basePath],
  );
  const { projects } = useProjects();
  const { providers, loading: providersLoading } = useProviders();
  const { settings, updateSetting } = useServerSettings();
  const { thinkingMode, effortLevel } = useModelSettings();
  const legacy = useMemo(
    () => ({ thinkingMode, effortLevel }),
    [effortLevel, thinkingMode],
  );
  const defaults = settings?.newSessionDefaults;
  const launchable = useMemo(() => launchableProviders(providers), [providers]);
  const sortedProjects = useMemo(
    () =>
      [...projects].sort((left, right) =>
        (right.lastActivity ?? "").localeCompare(left.lastActivity ?? ""),
      ),
    [projects],
  );

  const [selection, setSelection] = useState<CockpitLaunchSelection | null>(
    null,
  );
  const [projectChoice, setProjectChoice] = useState<string | null>(
    projectId ?? null,
  );
  const [folder, setFolder] = useState("");
  // A folder picked by favourite or picker before the project list arrived;
  // it moves to its project once the list knows it. Typing clears it.
  const [pickedFolder, setPickedFolder] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const favorites = useCockpitProjectFavorites();
  const favoriteMenu = useCockpitProjectFavoriteMenu(favorites);
  // Start only once the project is quiet: the server queues the session.
  const [whenQuiet, setWhenQuiet] = useState(false);
  const [message, setMessageState] = useState("");
  const messageValueRef = useRef(message);
  const setMessage = (next: string) => {
    messageValueRef.current = next;
    setMessageState(next);
  };
  const [files, setFiles] = useState<CockpitNewSessionFile[]>([]);
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>(
    {},
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [attachmentQuality] = useAttachmentUploadQuality();
  const messageRef = useRef<HTMLTextAreaElement>(null);
  // The mic button takes focus when pressed, so the caret is remembered from
  // the textarea's own selection events rather than read at insert time.
  const messageSelectionRef = useRef<{ start: number; end: number } | null>(
    null,
  );
  const dictatedCaretRef = useRef<number | null>(null);
  const dictation = useCockpitDictation(async (text, sendDirectly) => {
    if (
      sendDirectly &&
      (await start(insertDictation(messageValueRef.current, text, null).value))
    )
      return;
    if (!mountedRef.current) return;
    const selection = sendDirectly ? null : messageSelectionRef.current;
    const next = insertDictation(messageValueRef.current, text, selection);
    dictatedCaretRef.current = next.caret;
    messageSelectionRef.current = { start: next.caret, end: next.caret };
    setMessage(next.value);
  });
  // Runs after every render: the ref is only set by the update that inserts.
  useLayoutEffect(() => {
    const caret = dictatedCaretRef.current;
    if (caret === null) return;
    dictatedCaretRef.current = null;
    const input = messageRef.current;
    if (!input) return;
    // Phones would pop the keyboard over the form; leave focus where it was.
    if (!hasCoarsePointer()) input.focus({ preventScroll: true });
    input.setSelectionRange(caret, caret);
  });
  const fileInputRef = useRef<HTMLInputElement>(null);
  // When a phone keyboard rises the browser only scrolls the caret into
  // view; the start button right below the text would stay hidden under it.
  // On focus, and on each visual-viewport resize while the message has focus
  // (the keyboard animating in), the whole tool row is revealed.
  const toolRowRef = useRef<HTMLDivElement>(null);
  const stopRevealRef = useRef<(() => void) | null>(null);
  const revealToolRowOnKeyboard = () => {
    stopRevealRef.current?.();
    const viewport = window.visualViewport;
    if (!viewport) return;
    // The Cockpit applies the new viewport height a frame after the resize
    // event, so measure once that layout has landed.
    let frame: number | null = null;
    const reveal = () => {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        frame = requestAnimationFrame(() => {
          frame = null;
          toolRowRef.current?.scrollIntoView({ block: "nearest" });
        });
      });
    };
    viewport.addEventListener("resize", reveal);
    // Focus can also arrive with the keyboard already up (from the folder
    // field), when no resize follows.
    reveal();
    stopRevealRef.current = () => {
      viewport.removeEventListener("resize", reveal);
      if (frame !== null) cancelAnimationFrame(frame);
      stopRevealRef.current = null;
    };
  };
  useEffect(() => () => stopRevealRef.current?.(), []);
  // Files stay local until the start: an upload needs the session's folder.
  const attachFiles = (picked: File[]) => {
    if (starting || picked.length === 0) return;
    setFiles((current) => [
      ...current,
      ...picked.map((file) => ({
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
        file,
      })),
    ]);
    setError(null);
  };
  const attachmentDrop = useCockpitAttachmentDropTarget(attachFiles);
  useCockpitAppShare(
    (text) => {
      const current = messageValueRef.current;
      setMessage(current.trim() ? `${current}\n\n${text}` : text);
    },
    attachFiles,
    (count) => setError(t("cockpitAppShareMissingFiles", { count })),
    !starting,
  );
  // A start that finishes after this view was left must not navigate back;
  // the session still runs and shows up in the list.
  const mountedRef = useRef(true);
  /** The last creation whose outcome the host never confirmed. */
  const unconfirmedCreation = useRef<{
    sourceKey: string;
    intent: string;
    requestId: string;
    clientTimestamp: number;
    stagedAttachments: StagedAttachmentRef[];
  } | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);
  const projectOptions = useMemo(
    () =>
      sortedProjects.map((project) => (
        <option key={project.id} value={project.id}>
          {`${cockpitProjectName(project.name, project.path)} · ${shortPath(project.path)}`}
        </option>
      )),
    [sortedProjects],
  );
  const folderRef = useRef<HTMLInputElement>(null);
  const projectFieldId = useId();
  const messageFieldId = useId();

  // Seed once providers and saved defaults are known; later provider refreshes
  // must not overwrite what Joscha already picked.
  useEffect(() => {
    if (selection || settings === null || launchable.length === 0) return;
    setSelection(initialLaunchSelection(defaults, launchable, legacy));
  }, [defaults, launchable, legacy, selection, settings]);

  useEffect(() => {
    if (projectChoice !== null) return;
    const recent = sortedProjects[0];
    if (recent) setProjectChoice(recent.id);
  }, [projectChoice, sortedProjects]);

  // Desktop starts typing at once; on a phone the keyboard would cover the
  // settings, so focus waits for a tap there.
  useEffect(() => {
    if (window.matchMedia?.("(pointer: coarse)").matches) return;
    messageRef.current?.focus({ preventScroll: true });
  }, []);

  const providerInfo = launchable.find(
    (provider) => provider.name === selection?.provider,
  );
  const choices = selection ? launchChoices(selection, providerInfo, t) : null;
  const customFolder = projectChoice === OTHER_FOLDER;
  const folderPath = normalizeProjectPath(folder);
  const chosenProject = customFolder
    ? undefined
    : sortedProjects.find((project) => project.id === projectChoice);
  const currentPath = customFolder
    ? folderPath || null
    : (chosenProject?.path ?? null);
  const currentFavorite = currentPath
    ? findFavorite(favorites.favorites, currentPath)
    : undefined;

  /** A known project is picked in the list; any other folder is typed in. */
  const chooseFolder = (path: string) => {
    const project = projectForFolder(sortedProjects, path);
    if (project) {
      setPickedFolder(null);
      setProjectChoice(project.id);
    } else {
      setPickedFolder(path);
      setProjectChoice(OTHER_FOLDER);
      setFolder(path);
    }
  };

  useEffect(() => {
    if (!pickedFolder) return;
    const project = projectForFolder(sortedProjects, pickedFolder);
    if (!project) return;
    setPickedFolder(null);
    setProjectChoice(project.id);
  }, [pickedFolder, sortedProjects]);

  const toggleFavorite = () => {
    if (!currentPath || !favorites.ready || favorites.saving) return;
    const label = chosenProject?.name || defaultFavoriteLabel(currentPath);
    void favorites.save((current) =>
      currentFavorite
        ? removeFavorite(current, currentPath)
        : addFavorite(current, currentPath, label),
    );
  };
  const canConfigureStart =
    choices !== null &&
    !starting &&
    (customFolder ? folderPath.length > 0 : projectChoice !== null);
  const canStart =
    canConfigureStart &&
    (dictation.state === "recording" ||
      (dictation.state === "idle" && message.trim().length > 0));

  const update = (patch: Partial<CockpitLaunchSelection>) =>
    setSelection((current) => (current ? { ...current, ...patch } : current));

  const chooseProvider = (name: ProviderName) => {
    const next = launchable.find((provider) => provider.name === name);
    if (!next) return;
    setSelection((current) =>
      current && current.provider !== name
        ? selectionForProvider(defaults, next, legacy, current.permissionMode)
        : current,
    );
  };

  /**
   * Upstream accepts a new session only through the durable creation request
   * (`session-creations`, upstream 085beaf0a): files are uploaded first as
   * staged attachments and travel with the first message. A fresh request ID
   * per attempt; when the reply is lost, the saved receipt is fetched once.
   * A failed upload leaves the form filled for another try. Every step uses
   * the host chosen at the start, even if the view switches hosts meanwhile.
   */
  const createSession = async (
    transport: SourceTransport,
    sourceKey: string,
    targetProjectId: string,
    text: string,
    options: SessionOptions,
  ): Promise<SessionCreationReceipt> => {
    const intent = JSON.stringify({
      targetProjectId,
      text,
      options,
      files: files.map((item) => item.id),
    });
    let attempt = unconfirmedCreation.current;
    if (attempt?.sourceKey !== sourceKey || attempt.intent !== intent) {
      const imageProfile = getAttachmentUploadProfile(
        attachmentQuality,
        providerInfo,
        options.model,
      );
      const staged: ComposerStagedAttachment[] = [];
      const batchId = generateUUID();
      try {
        for (const item of files) {
          staged.push(
            await uploadWithStallGuard(item.file, transport, {
              batchId,
              imageProfile,
              stalledMessage: t("cockpitUploadStalled"),
              onProgress: (percent) => {
                if (!mountedRef.current) return;
                setUploadProgress((current) => ({
                  ...current,
                  [item.id]: percent,
                }));
              },
            }),
          );
        }
      } catch (uploadError) {
        throw new Error(
          t("newSessionUploadError", {
            message:
              uploadError instanceof Error
                ? uploadError.message
                : String(uploadError),
          }),
        );
      } finally {
        revokeAttachmentPreviewUrls(staged);
      }
      attempt = {
        sourceKey,
        intent,
        requestId: generateUUID(),
        clientTimestamp: Date.now(),
        stagedAttachments: staged.map(toPersistedStagedAttachmentRef),
      };
      // Kept until the host answers for certain: a retry after a lost reply
      // sends the same request ID, so the host replays its saved receipt
      // instead of starting a second session.
      unconfirmedCreation.current = attempt;
    }
    try {
      const receipt = await requestCockpitSessionCreation(
        transport,
        targetProjectId,
        {
          requestId: attempt.requestId,
          message: text,
          options,
          clientTimestamp: attempt.clientTimestamp,
          stagedAttachments: attempt.stagedAttachments,
        },
      );
      unconfirmedCreation.current = null;
      return receipt;
    } catch (error) {
      if (isFinalCreationRefusal(error)) unconfirmedCreation.current = null;
      throw error;
    }
  };

  // Files travel only with a session that starts now.
  const pendingQueue = useRef<{ key: string; timestamp: number } | null>(null);
  const queueing = whenQuiet && files.length === 0;

  const start = async (value: string) => {
    const text = value.trim();
    if (!canConfigureStart || !choices || !text) return false;
    const transport = runtime.transport;
    const sourceKey = runtime.sourceKey;
    const submittedDraft = messageValueRef.current;
    const keepNewDraft = () => {
      if (!mountedRef.current) return true;
      if (messageValueRef.current === submittedDraft) return false;
      setFiles([]);
      setUploadProgress({});
      setStarting(false);
      setSavedNotice(t(queueing ? "cockpitNowQueue" : "cockpitSessionCreated"));
      return true;
    };
    setStarting(true);
    setSavedNotice(null);
    setError(null);
    try {
      let targetProjectId = projectChoice;
      if (customFolder) {
        const added = await transport.fetch<{ project: { id: string } }>(
          "/projects",
          {
            method: "POST",
            body: JSON.stringify({ path: folderPath }),
          },
        );
        targetProjectId = added.project.id;
      }
      if (!targetProjectId) throw new Error(t("newSessionProjectNotFound"));
      const options = launchOptions(choices);
      const remembered = rememberLaunch(defaults, choices.effective, legacy);
      if (queueing) {
        const path = `/projects/${targetProjectId}/queue`;
        const key = JSON.stringify([sourceKey, targetProjectId, text, options]);
        const pending = pendingQueue.current;
        let queue: ProjectQueueResponse;
        if (pending?.key === key) {
          // A completed item can already have left the queue. An empty
          // listing is not proof that the original POST failed.
          queue = await transport.fetch<ProjectQueueResponse>(path);
          if (
            !queue.items.some(
              (item) =>
                item.target.type === "new-session" &&
                item.message.metadata?.clientTimestamp === pending.timestamp &&
                item.message.text === text,
            )
          )
            throw new Error(t("cockpitQueueUnconfirmed"));
        } else {
          const timestamp = Date.now();
          pendingQueue.current = { key, timestamp };
          try {
            const queued = await transport.fetch<{
              queue: ProjectQueueResponse;
            }>(path, {
              method: "POST",
              body: JSON.stringify(
                cockpitQueuedSessionRequest(text, options, timestamp),
              ),
            });
            queue = queued.queue;
          } catch (error) {
            if (isFinalCreationRefusal(error)) pendingQueue.current = null;
            throw error;
          }
        }
        pendingQueue.current = null;
        runtime.summary.reportProjectQueueCollectionSnapshot(queue);
        if (remembered) {
          void updateSetting("newSessionDefaults", remembered).catch(() => {});
        }
        if (keepNewDraft()) return true;
        void navigate(navigation.cockpit);
        return true;
      }
      const result = await createSession(
        transport,
        sourceKey,
        targetProjectId,
        text,
        options,
      );
      if (remembered) {
        void updateSetting("newSessionDefaults", remembered).catch(() => {});
      }
      if (keepNewDraft()) return true;
      void navigate(navigation.session(result.projectId, result.sessionId), {
        state: createSessionNavigationState({
          initialTitle: text,
          initialModel: choices.effective.model ?? undefined,
          initialProvider:
            (result.provider as ProviderName | undefined) ??
            choices.effective.provider ??
            undefined,
        }),
      });
      return true;
    } catch (err) {
      if (!mountedRef.current) return false;
      // A sleeping or unreachable host surfaced as the bare "signal timed
      // out" (Joscha 29.09.2026); say what is going on instead.
      setError(
        isRequestDeadlineError(err) || isNetworkFailure(err)
          ? t("cockpitHostUnreachable")
          : err instanceof Error && err.message
            ? err.message
            : t("newSessionStartError"),
      );
      setUploadProgress({});
      setStarting(false);
      return false;
    }
  };

  // Opened directly (an Android share or shortcut, a new tab) the form is
  // the first entry: going back would do nothing or leave the Cockpit.
  const cancel = () => {
    const historyIndex = (window.history.state as { idx?: unknown } | null)
      ?.idx;
    if (location.key === "default" || historyIndex === 0) {
      void navigate(navigation.cockpit, { replace: true });
    } else {
      void navigate(-1);
    }
  };

  const startLabel = starting
    ? t("cockpitNewSessionStarting")
    : dictation.state === "recording"
      ? t("cockpitDictationEndAndStart")
      : queueing
        ? t("cockpitNewSessionQueue")
        : t("newSessionStartAction");

  const submitMessage = () => {
    if (!canStart) return;
    if (dictation.state === "recording") dictation.stop(true);
    else void start(messageValueRef.current);
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    submitMessage();
  };

  const onMessageKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    dictation.discardOnEscape(event);
    if (
      event.key !== "Enter" ||
      event.shiftKey ||
      event.repeat ||
      event.keyCode === 229 ||
      event.nativeEvent.isComposing
    )
      return;
    // On touch keyboards Enter stays a line break; the button starts.
    if (window.matchMedia?.("(pointer: coarse)").matches) return;
    event.preventDefault();
    submitMessage();
  };

  return (
    <>
      <form
        {...attachmentDrop.handlers}
        aria-labelledby="cockpit-new-session-title"
        className={styles.root}
        onSubmit={submit}
      >
        <header className={styles.header}>
          <CockpitMobileHeader>
            <h2 id="cockpit-new-session-title">{t("sidebarNewSession")}</h2>
          </CockpitMobileHeader>
        </header>

        <section className={styles.card}>
          <div className={styles.messageField}>
            <Textarea
              touchTarget="large"
              aria-label={t("cockpitNewSessionMessageLabel")}
              id={messageFieldId}
              onChange={(event) => setMessage(event.target.value)}
              onBlur={() => stopRevealRef.current?.()}
              onFocus={revealToolRowOnKeyboard}
              onKeyDown={onMessageKeyDown}
              onSelect={(event) => {
                messageSelectionRef.current = {
                  start: event.currentTarget.selectionStart,
                  end: event.currentTarget.selectionEnd,
                };
              }}
              ref={messageRef}
              rows={5}
              value={message}
            />
          </div>
          {/* One quiet tool row right under the text, like the session
              composer: attach on the left, dictation beside the start arrow
              on the right, so the keyboard never hides them (Joscha
              01.12.2026, mic beside the arrow 03.12.2026). */}
          <div className={styles.toolRow} ref={toolRowRef}>
            <input
              className={styles.fileInput}
              multiple
              onChange={(event) => {
                attachFiles(Array.from(event.target.files ?? []));
                event.target.value = "";
              }}
              ref={fileInputRef}
              tabIndex={-1}
              type="file"
            />
            <IconButton
              variant="ghost"
              size="large"
              touchTarget="large"
              disabled={starting}
              label={t("toolbarAttachFiles")}
              onClick={() => fileInputRef.current?.click()}
              tooltip={t("cockpitComposerAttachmentHint")}
              type="button"
            >
              <PcIcon name="attach" size="var(--pc-ic-lg)" />
            </IconButton>
            <span aria-hidden="true" className={styles.spacer} />
            {files.length === 0 && (
              <Button
                aria-pressed={whenQuiet}
                variant={whenQuiet ? "attention-outline" : "ghost"}
                size="large"
                touchTarget="large"
                disabled={starting}
                onClick={() => setWhenQuiet((current) => !current)}
                title={t("cockpitNewSessionWhenQuietHint")}
                type="button"
              >
                <PcIcon name="history" />
                <span>{t("cockpitNewSessionWhenQuiet")}</span>
              </Button>
            )}
            <Button
              variant="ghost"
              size="large"
              touchTarget="large"
              className={styles.cancel}
              disabled={starting}
              onClick={cancel}
              type="button"
            >
              {t("cockpitNewSessionCancel")}
            </Button>
            <CockpitDictationButton dictation={dictation} variant="ghost" />
            <ButtonBase
              aria-busy={starting || undefined}
              aria-label={startLabel}
              className={styles.startButton}
              disabled={!canStart}
              title={startLabel}
              type="submit"
            >
              {starting ? (
                <Spinner size="small" />
              ) : (
                <PcIcon name="arrow-up" size="var(--pc-ic-lg)" />
              )}
            </ButtonBase>
          </div>
          {savedNotice && <p role="status">{savedNotice}</p>}
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}
          {dictation.error && (
            <p className={styles.error} role="alert">
              {dictation.error}
              {dictation.canRetry && (
                <>
                  {" "}
                  <Button
                    size="small"
                    variant="outline"
                    onClick={dictation.retry}
                  >
                    {t("cockpitDictationRetry")}
                  </Button>
                </>
              )}
            </p>
          )}
          {files.length > 0 && (
            <ul
              aria-label={t("toolbarAttachFiles")}
              className={styles.attachments}
            >
              {files.map((item) => (
                <li key={item.id}>
                  <span className={styles.fileName} title={item.file.name}>
                    {item.file.name}
                  </span>
                  {uploadProgress[item.id] !== undefined && (
                    <span className={styles.fileStatus}>
                      {uploadProgress[item.id]}%
                    </span>
                  )}
                  <IconButton
                    variant="ghost"
                    touchTarget="large"
                    label={t("attachmentRemove", {
                      name: item.file.name,
                    })}
                    disabled={starting}
                    onClick={() =>
                      setFiles((current) =>
                        current.filter((candidate) => candidate.id !== item.id),
                      )
                    }
                    type="button"
                  >
                    ×
                  </IconButton>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className={styles.card}>
          <div className={styles.field}>
            <label className={styles.label} htmlFor={projectFieldId}>
              {t("newSessionProjectPathLabel")}
            </label>
            <div className={styles.folderRow}>
              <Select
                touchTarget="large"
                className={styles.select}
                id={projectFieldId}
                onChange={(event) => {
                  setPickedFolder(null);
                  setProjectChoice(event.target.value);
                  if (event.target.value === OTHER_FOLDER) {
                    requestAnimationFrame(() => folderRef.current?.focus());
                  }
                }}
                value={projectChoice ?? ""}
              >
                {projectChoice === null && <option value="" />}
                {projectOptions}
                <option value={OTHER_FOLDER}>
                  {t("cockpitNewSessionOtherFolder")}
                </option>
              </Select>
              <IconButton
                size="large"
                variant="outline"
                touchTarget="large"
                label={t("cockpitFolderPickerOpen")}
                className={styles.iconButton}
                onClick={() => setPickerOpen(true)}
                type="button"
              >
                <FolderIcon />
              </IconButton>
              <IconButton
                size="large"
                variant="outline"
                touchTarget="large"
                label={t(
                  currentFavorite
                    ? "cockpitProjectFavoriteRemove"
                    : "cockpitProjectFavoriteAdd",
                )}
                aria-pressed={currentFavorite !== undefined}
                className={styles.iconButton}
                disabled={!currentPath || !favorites.ready || favorites.saving}
                onClick={toggleFavorite}
                title={t(
                  currentFavorite
                    ? "cockpitProjectFavoriteRemove"
                    : "cockpitProjectFavoriteAdd",
                )}
                type="button"
              >
                <StarIcon />
              </IconButton>
            </div>
            {customFolder && (
              <TextInput
                touchTarget="large"
                aria-label={t("newSessionProjectPathLabel")}
                autoCapitalize="off"
                autoCorrect="off"
                onChange={(event) => {
                  setPickedFolder(null);
                  setFolder(event.target.value);
                }}
                placeholder="~/Projects/…"
                ref={folderRef}
                spellCheck={false}
                value={folder}
              />
            )}
          </div>

          <CockpitProjectFavorites
            controller={favorites}
            currentPath={currentPath}
            onChoose={(favorite) => chooseFolder(favorite.path)}
            onOpenMenu={favoriteMenu.open}
          />

          {launchable.length > 1 && selection && (
            <div className={styles.field}>
              <span className={styles.label}>
                {t("newSessionProviderTitle")}
              </span>
              <SegmentedControl
                aria-label={t("newSessionProviderTitle")}
                className={runSettingsStyles.segments}
                options={launchable.map((provider) => ({
                  value: provider.name,
                  label: provider.displayName,
                  tooltip: provider.authenticated
                    ? undefined
                    : t("newSessionProviderStatusNotAuthenticated"),
                }))}
                value={selection.provider}
                onChange={chooseProvider}
              />
            </div>
          )}

          {choices ? (
            <>
              <CockpitAccountField
                choices={choices}
                onChange={(modelProvider) => update({ modelProvider })}
              />
              <CockpitModelField
                compactLabels
                models={choices.models}
                onChange={(model) => update({ model })}
                value={choices.effective.model}
              />
              {choices.supportsThinking && (
                <CockpitThinkingField
                  effort={choices.effective.effortLevel}
                  effortOptions={choices.effortOptions}
                  mode={choices.effective.thinkingMode}
                  modes={choices.thinkingModes}
                  onEffortChange={(effortLevel) => update({ effortLevel })}
                  onModeChange={(thinkingMode) => update({ thinkingMode })}
                />
              )}
              {choices.supportsPermissionMode && (
                <CockpitPermissionField
                  modes={choices.permissionModes}
                  onChange={(permissionMode) => update({ permissionMode })}
                  value={choices.effective.permissionMode}
                />
              )}
            </>
          ) : (
            <p className={styles.loading} role="status">
              {providersLoading || settings === null
                ? t("cockpitLoadingTitle")
                : t("cockpitNewSessionNoProvider")}
            </p>
          )}
        </section>
        <CockpitAttachmentDropCue
          label={t("cockpitComposerDropFiles")}
          visible={attachmentDrop.draggingFiles}
        />
      </form>
      {/* Beside the form: the menu's rename field is a form of its own, and
          Enter in the picker's filter must not start the session. */}
      {favoriteMenu.element}
      {pickerOpen && (
        <CockpitFolderPicker
          initialPath={currentPath ?? undefined}
          onClose={() => setPickerOpen(false)}
          onPick={(path) => {
            setPickerOpen(false);
            chooseFolder(path);
          }}
        />
      )}
    </>
  );
}

/** fetch() rejects with a TypeError when the host cannot be reached at all. */
function isNetworkFailure(error: unknown): boolean {
  return (
    error instanceof TypeError &&
    /failed to fetch|networkerror|load failed/i.test(error.message)
  );
}
