import {
  type KeyboardEvent,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { useVersion } from "../hooks/useVersion";
import { useI18n } from "../i18n";
import { transcribeSpeechAudio } from "../lib/speechProviders/YaServerProvider";

export const COCKPIT_DICTATION_BACKEND = "ya-groq";
/** Long enough for a spoken brief, well below Groq's 25 MB upload limit. */
const MAX_RECORDING_MS = 10 * 60 * 1000;

export type CockpitDictationState = "idle" | "recording" | "transcribing";

/** WebKit (Mac app, iOS) records mp4; Chromium and Firefox record webm. */
function recorderMimeType(): string | undefined {
  for (const mime of [
    "audio/webm;codecs=opus",
    "audio/webm",
    "audio/mp4",
    "audio/ogg;codecs=opus",
  ]) {
    if (MediaRecorder.isTypeSupported(mime)) return mime;
  }
  return undefined;
}

function canRecord(): boolean {
  return (
    typeof MediaRecorder !== "undefined" &&
    typeof navigator !== "undefined" &&
    typeof navigator.mediaDevices?.getUserMedia === "function"
  );
}

/**
 * Press-to-toggle dictation through the server's Groq backend (Grok stands in). The button is
 * offered only when the server advertises `ya-groq`, so hosts without a key
 * pool show no dead control. The caller inserts or submits the text only once
 * Groq answers.
 */
export function useCockpitDictation(
  onText: (text: string, sendDirectly: boolean) => void | Promise<void>,
  onDetachedText?: (text: string) => void,
) {
  const { t } = useI18n();
  const { version } = useVersion();
  const [state, setState] = useState<CockpitDictationState>("idle");
  const [error, setError] = useState<string | null>(null);
  const [failedAudio, setFailedAudio] = useState<Blob | null>(null);
  // One recording at a time: the lock is taken synchronously on click, before
  // the permission prompt, and released only when the attempt ends, so a
  // double click cannot open a second microphone stream.
  const busyRef = useRef(false);
  const recordingRef = useRef<{
    recorder: MediaRecorder;
    release: () => void;
    sendDirectly: boolean;
  } | null>(null);
  const aliveRef = useRef(true);
  const onTextRef = useRef(onText);
  onTextRef.current = onText;
  const onDetachedTextRef = useRef(onDetachedText);
  onDetachedTextRef.current = onDetachedText;

  const available =
    canRecord() &&
    (version?.voiceBackends ?? []).includes(COCKPIT_DICTATION_BACKEND);

  useLayoutEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
      const recording = recordingRef.current;
      recordingRef.current = null;
      // A stop already requested still produces a transcript for this draft.
      if (
        recording &&
        (recording.recorder.state !== "inactive" || !onDetachedTextRef.current)
      ) {
        recording.release();
      }
    };
  }, []);

  const finish = useCallback((message?: string) => {
    busyRef.current = false;
    if (!aliveRef.current) return;
    if (message) setError(message);
    setState("idle");
  }, []);

  const stop = useCallback((sendDirectly = false) => {
    const recording = recordingRef.current;
    if (!recording) return;
    recording.sendDirectly ||= sendDirectly;
    setState("transcribing");
    // The limit may already have called stop(), with onstop still queued.
    if (recording.recorder.state !== "inactive") recording.recorder.stop();
  }, []);

  const discard = useCallback(() => {
    const recording = recordingRef.current;
    if (!recording) return;
    recordingRef.current = null;
    recording.release();
    finish();
  }, [finish]);

  const transcribe = useCallback(
    async (audio: Blob, sendDirectly = false) => {
      if (aliveRef.current) {
        setFailedAudio(null);
        setError(null);
        setState("transcribing");
      }
      try {
        const { text } = await transcribeSpeechAudio(
          audio,
          COCKPIT_DICTATION_BACKEND,
        );
        const spoken = text.trim();
        if (spoken) {
          if (aliveRef.current) await onTextRef.current(spoken, sendDirectly);
          else onDetachedTextRef.current?.(spoken);
        }
        finish(
          !spoken && sendDirectly ? t("cockpitDictationNoSpeech") : undefined,
        );
      } catch (cause) {
        const message = cause instanceof Error ? cause.message : String(cause);
        if (aliveRef.current) setFailedAudio(audio);
        finish(t("cockpitDictationFailed", { message }));
      }
    },
    [finish, t],
  );

  const retry = useCallback(() => {
    if (busyRef.current || !failedAudio) return;
    busyRef.current = true;
    void transcribe(failedAudio);
  }, [failedAudio, transcribe]);

  const start = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setError(null);
    setFailedAudio(null);
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      finish(t("cockpitDictationMicDenied"));
      return;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    const releaseStream = () => {
      clearTimeout(timer);
      for (const track of stream.getTracks()) track.stop();
    };
    if (!aliveRef.current) {
      releaseStream();
      finish();
      return;
    }

    let recorder: MediaRecorder;
    const chunks: Blob[] = [];
    try {
      const mimeType = recorderMimeType();
      recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) chunks.push(event.data);
      };
      recorder.start();
    } catch (cause) {
      releaseStream();
      finish(
        t("cockpitDictationFailed", {
          message: cause instanceof Error ? cause.message : String(cause),
        }),
      );
      return;
    }

    // Discard detaches the handlers before stopping so it cannot upload.
    const release = () => {
      recorder.onstop = null;
      recorder.onerror = null;
      if (recorder.state !== "inactive") recorder.stop();
      releaseStream();
    };
    const recording = { recorder, release, sendDirectly: false };
    recordingRef.current = recording;
    recorder.onerror = () => {
      if (recordingRef.current?.recorder === recorder) {
        recordingRef.current = null;
      }
      release();
      finish(t("cockpitDictationFailed", { message: "recorder error" }));
    };
    recorder.onstop = () => {
      if (recordingRef.current?.recorder === recorder) {
        recordingRef.current = null;
      }
      releaseStream();
      const audio = new Blob(chunks, {
        type: recorder.mimeType || "audio/webm",
      });
      if (audio.size === 0) {
        finish(
          recording.sendDirectly ? t("cockpitDictationNoSpeech") : undefined,
        );
        return;
      }
      void transcribe(audio, recording.sendDirectly);
    };
    timer = setTimeout(() => {
      if (recorder.state !== "inactive") recorder.stop();
    }, MAX_RECORDING_MS);
    setState("recording");
  }, [finish, t, transcribe]);

  const toggle = useCallback(() => {
    if (state === "recording") stop();
    else if (state === "idle") void start();
  }, [start, state, stop]);

  const discardOnEscape = (event: KeyboardEvent) => {
    if (
      state !== "recording" ||
      event.key !== "Escape" ||
      event.nativeEvent.isComposing ||
      event.keyCode === 229
    ) {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    discard();
  };

  return {
    available,
    canRetry: failedAudio !== null,
    discard,
    discardOnEscape,
    error,
    retry,
    state,
    stop,
    toggle,
  };
}

/**
 * Insert dictated text at the textarea's caret (or the end when it has no
 * focus), padding with single spaces so words never fuse. Returns the new
 * value and the caret position after the inserted text.
 */
export function insertDictation(
  value: string,
  text: string,
  selection: { start: number; end: number } | null,
): { value: string; caret: number } {
  const start = selection?.start ?? value.length;
  const end = selection?.end ?? value.length;
  const before = value.slice(0, start);
  const after = value.slice(end);
  const lead = before && !/\s$/.test(before) ? " " : "";
  const trail = after && !/^\s/.test(after) ? " " : "";
  const inserted = `${lead}${text}${trail}`;
  return {
    value: `${before}${inserted}${after}`,
    caret: before.length + lead.length + text.length,
  };
}
