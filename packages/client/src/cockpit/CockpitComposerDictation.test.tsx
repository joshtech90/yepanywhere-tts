import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { UrlProjectId } from "@yep-anywhere/shared";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { BROWSER_LOCAL_KEYS, UI_KEYS } from "../lib/storageKeys";
import { CockpitComposer } from "./CockpitComposer";
import {
  cockpitComposerDraftKey,
  readCockpitComposerDraft,
} from "./core/composer";
import type { CockpitComposerSessionPort } from "./useCockpitComposer";
import { insertDictation } from "./useCockpitDictation";

const mocks = vi.hoisted(() => ({
  voiceBackends: ["ya-groq"] as string[],
  transcribe: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("../contexts/SourceRuntimeContext", () => ({
  useCurrentSourceRuntime: () => ({
    sourceKey: "local",
    transport: { fetch: mocks.fetch, upload: vi.fn() },
  }),
}));
vi.mock("../hooks/useProviders", () => ({
  useProviders: () => ({ providers: [] }),
}));
vi.mock("../hooks/useVersion", () => ({
  useVersion: () => ({ version: { voiceBackends: mocks.voiceBackends } }),
}));
vi.mock("../lib/speechProviders/yaServerSpeechTransport", () => ({
  transcribeSpeechAudio: mocks.transcribe,
}));

class FakeRecorder {
  static isTypeSupported = () => true;
  state: "inactive" | "recording" = "inactive";
  mimeType = "audio/webm;codecs=opus";
  ondataavailable: ((event: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  start() {
    this.state = "recording";
  }
  stop() {
    if (this.state === "inactive") return;
    this.state = "inactive";
    this.ondataavailable?.({ data: new Blob(["voice"]) });
    this.onstop?.();
  }
}

const port = {
  actualSessionId: "session-1",
  addPendingMessage: vi.fn(() => ({ tempId: "temp-1" })),
  permissionMode: "default",
  processState: "idle",
  reconnectStream: vi.fn(),
  removePendingMessage: vi.fn(),
  session: {
    id: "session-1",
    projectId: "project-1" as UrlProjectId,
    projectName: "Atlas",
    title: "Demo",
    fullTitle: "Demo",
    createdAt: "2026-09-24T09:00:00.000Z",
    updatedAt: "2026-09-24T09:00:01.000Z",
    messageCount: 2,
    ownership: { owner: "none" },
    provider: "codex",
    model: "gpt-5.6-luna",
  },
  setDeferredMessages: vi.fn(),
  setProcessState: vi.fn(),
  setStatus: vi.fn(),
  status: { owner: "none" },
} as unknown as CockpitComposerSessionPort;

function composerTree(sessionPort = port, sessionId = "session-1") {
  return (
    <I18nProvider>
      <CockpitComposer
        projectId="project-1"
        sessionId={sessionId}
        sessionPort={sessionPort}
      />
    </I18nProvider>
  );
}

function renderComposer(sessionPort = port, sessionId = "session-1") {
  return render(composerTree(sessionPort, sessionId));
}

const stopTrack = vi.fn();

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(UI_KEYS.locale, "en");
  mocks.voiceBackends = ["ya-groq"];
  mocks.transcribe.mockReset();
  mocks.fetch.mockReset().mockResolvedValue({});
  stopTrack.mockReset();
  vi.stubGlobal("MediaRecorder", FakeRecorder);
  Object.defineProperty(navigator, "mediaDevices", {
    configurable: true,
    value: {
      getUserMedia: vi.fn(async () => ({
        getTracks: () => [{ stop: stopTrack }],
      })),
    },
  });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Cockpit dictation", () => {
  it("offers no mic when the server has no Groq backend", () => {
    mocks.voiceBackends = ["ya-deepgram"];
    renderComposer();
    expect(screen.queryByRole("button", { name: "Dictate (Groq)" })).toBeNull();
  });

  it("keeps a failed recording for a retry without re-recording", async () => {
    mocks.transcribe.mockRejectedValueOnce(new Error("Groq down; Grok down"));
    renderComposer();
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dictate (Groq)" }));
    });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Stop dictation" }));
    });
    const retry = await screen.findByRole("button", { name: "Try again" });
    expect(screen.getByRole("alert").textContent).toContain("Grok down");

    mocks.transcribe.mockResolvedValueOnce({ text: "gerettet" });
    await act(async () => {
      fireEvent.click(retry);
    });
    await waitFor(() => expect(input.value).toContain("gerettet"));
    expect(mocks.transcribe).toHaveBeenCalledTimes(2);
    expect(mocks.transcribe.mock.calls[1]?.[0]).toBe(
      mocks.transcribe.mock.calls[0]?.[0],
    );
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("keeps keystrokes typed while Groq transcribes and inserts at the caret", async () => {
    let answer: (value: { text: string }) => void = () => {};
    mocks.transcribe.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderComposer();
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;

    fireEvent.change(input, { target: { value: "Bitte  pruefen" } });
    input.setSelectionRange(6, 6);
    fireEvent.select(input);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dictate (Groq)" }));
    });
    fireEvent.click(screen.getByRole("button", { name: "Stop dictation" }));
    expect(stopTrack).toHaveBeenCalled();
    expect(
      (
        screen.getByRole("button", {
          name: "Transcribing…",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);

    // Typing continues while the upload is in flight, keystroke by keystroke.
    for (const char of " jetzt") {
      fireEvent.change(input, { target: { value: input.value + char } });
    }
    await act(async () => {
      answer({ text: "den Server" });
    });

    await waitFor(() =>
      expect(input.value).toBe("Bitte den Server pruefen jetzt"),
    );
    expect(mocks.transcribe).toHaveBeenCalledWith(expect.any(Blob), "ya-groq");
  });

  it("discards a held recording without uploading it or restarting the mic", async () => {
    vi.stubGlobal("PointerEvent", MouseEvent);
    vi.useFakeTimers();
    try {
      renderComposer();
      const input = screen.getByRole<HTMLTextAreaElement>("textbox");
      fireEvent.change(input, { target: { value: "Leave my draft here" } });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Dictate (Groq)" }));
      });
      const mic = screen.getByRole("button", { name: "Stop dictation" });
      const press = new MouseEvent("pointerdown", { bubbles: true, button: 0 });
      Object.defineProperty(press, "pointerType", { value: "touch" });
      fireEvent(mic, press);
      act(() => vi.advanceTimersByTime(510));
      fireEvent.pointerUp(mic);
      fireEvent.click(mic);
      expect(screen.getByRole("button", { name: "Dictate (Groq)" })).toBe(mic);
      expect(stopTrack).toHaveBeenCalledTimes(1);
      expect(mocks.transcribe).not.toHaveBeenCalled();
      expect(input.value).toBe("Leave my draft here");
    } finally {
      vi.useRealTimers();
    }
  });

  it("steers with the spoken and typed text and disables sending and queueing during transcription", async () => {
    localStorage.setItem(BROWSER_LOCAL_KEYS.thinkingMode, "off");
    localStorage.setItem(BROWSER_LOCAL_KEYS.showThinking, "off");
    let answer: (value: { text: string }) => void = () => {};
    mocks.transcribe.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
    );
    renderComposer({
      ...port,
      processState: "in-turn",
      status: { owner: "self", processId: "process-1" },
    });
    const input = screen.getByRole<HTMLTextAreaElement>("textbox");
    fireEvent.change(input, { target: { value: "Look at" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dictate (Groq)" }));
    });
    const primary = screen.getByRole<HTMLButtonElement>("button", {
      name: "End recording and steer",
    });
    const queue = screen.getByRole<HTMLButtonElement>("button", {
      name: "Queue message",
    });
    expect(queue.disabled).toBe(false);
    fireEvent.click(primary);
    expect(primary.disabled).toBe(true);
    expect(queue.disabled).toBe(true);
    fireEvent.click(primary);
    fireEvent.click(queue);
    expect(fireEvent.keyDown(input, { key: "Enter", ctrlKey: true })).toBe(
      false,
    );
    expect(fireEvent.keyDown(input, { key: "Enter", metaKey: true })).toBe(
      false,
    );
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.transcribe).toHaveBeenCalledTimes(1);
    fireEvent.change(input, { target: { value: "Look at both" } });
    await act(async () => answer({ text: "projects" }));
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = mocks.fetch.mock.calls[0] ?? [];
    expect(url).toBe("/sessions/session-1/messages");
    const body = JSON.parse(init.body);
    expect(body).not.toHaveProperty("thinking");
    expect(body).not.toHaveProperty("showThinking");
    expect(body).toMatchObject({
      message: "Look at both projects",
      messageMetadata: { deliveryIntent: "steer" },
    });
    expect(input.value).toBe("");
  });

  it("discards with Escape while the textarea keeps focus", async () => {
    renderComposer();
    const input = screen.getByRole<HTMLTextAreaElement>("textbox");
    fireEvent.change(input, { target: { value: "Leave my draft here" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dictate (Groq)" }));
    });
    input.focus();
    expect(fireEvent.keyDown(input, { key: "Escape", isComposing: true })).toBe(
      true,
    );
    expect(stopTrack).not.toHaveBeenCalled();
    expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(false);
    expect(document.activeElement).toBe(input);
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(mocks.transcribe).not.toHaveBeenCalled();
    expect(input.value).toBe("Leave my draft here");
    expect(fireEvent.keyDown(input, { key: "Escape" })).toBe(true);
  });

  it.each([
    { label: "Stop dictation", remap: false },
    { label: "End recording and send", remap: true },
  ])(
    "keeps the transcript in the session draft after unmount ($label)",
    async ({ label, remap }) => {
      let answer: (value: { text: string }) => void = () => {};
      mocks.transcribe.mockReturnValue(
        new Promise((resolve) => {
          answer = resolve;
        }),
      );
      const view = renderComposer();
      fireEvent.change(screen.getByRole("textbox"), {
        target: { value: "Before" },
      });
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Dictate (Groq)" }));
      });
      fireEvent.click(screen.getByRole("button", { name: label }));
      expect(mocks.transcribe).toHaveBeenCalledTimes(1);
      const actualSessionId = remap ? "canonical-1" : "session-1";
      const canonicalPort = { ...port, actualSessionId };
      if (remap) view.rerender(composerTree(canonicalPort));
      view.unmount();

      // The receiving session can have been reopened and edited in the meantime.
      renderComposer(canonicalPort, actualSessionId);
      const reopened = screen.getByRole<HTMLTextAreaElement>("textbox");
      fireEvent.change(reopened, { target: { value: "Latest draft" } });
      await act(async () => answer({ text: "and dictated" }));
      expect(reopened.value).toBe("Latest draft and dictated");
      expect(
        readCockpitComposerDraft(
          cockpitComposerDraftKey("local", "project-1", actualSessionId),
        ),
      ).toBe(reopened.value);
      expect(mocks.fetch).not.toHaveBeenCalled();
    },
  );

  it("accepts the send arrow after the recording limit, before the stop event", async () => {
    let dispatchStop = () => {};
    vi.stubGlobal(
      "MediaRecorder",
      class extends FakeRecorder {
        override stop() {
          this.state = "inactive";
          dispatchStop = () => {
            this.ondataavailable?.({ data: new Blob(["voice"]) });
            this.onstop?.();
          };
        }
      },
    );
    vi.useFakeTimers();
    try {
      mocks.transcribe.mockResolvedValue({ text: "The whole recording" });
      renderComposer();
      await act(async () => {
        fireEvent.click(screen.getByRole("button", { name: "Dictate (Groq)" }));
      });
      act(() => vi.advanceTimersByTime(10 * 60 * 1000));
      fireEvent.click(
        screen.getByRole("button", { name: "End recording and send" }),
      );
      await act(async () => dispatchStop());
      expect(mocks.fetch).toHaveBeenCalledTimes(1);
      expect(JSON.parse(mocks.fetch.mock.calls[0]?.[1].body).message).toBe(
        "The whole recording",
      );
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps the typed draft and reports silence after the direct-send arrow", async () => {
    mocks.transcribe.mockResolvedValueOnce({ text: " " });
    renderComposer();
    const input = screen.getByRole<HTMLTextAreaElement>("textbox");
    fireEvent.change(input, { target: { value: "Only typed text" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dictate (Groq)" }));
    });
    fireEvent.click(
      screen.getByRole("button", { name: "End recording and send" }),
    );
    expect((await screen.findByRole("alert")).textContent).toContain(
      "No speech detected",
    );
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(input.value).toBe("Only typed text");
  });
});

describe("Cockpit dictation microphone ownership", () => {
  it("opens one microphone for a double click and releases it on unmount", async () => {
    let grant: () => void = () => {};
    const getUserMedia = vi.fn(
      () =>
        new Promise((resolve) => {
          grant = () => resolve({ getTracks: () => [{ stop: stopTrack }] });
        }),
    );
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia },
    });
    const view = renderComposer();
    const mic = screen.getByRole("button", { name: "Dictate (Groq)" });

    fireEvent.click(mic);
    fireEvent.click(mic);
    await act(async () => grant());

    expect(getUserMedia).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Stop dictation" })).toBeTruthy();
    view.unmount();
    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(mocks.transcribe).not.toHaveBeenCalled();
  });

  it("releases the microphone and reports when the recorder cannot start", async () => {
    vi.stubGlobal(
      "MediaRecorder",
      class extends FakeRecorder {
        override start(): void {
          throw new Error("encoder unavailable");
        }
      },
    );
    renderComposer();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Dictate (Groq)" }));
    });

    expect(stopTrack).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toContain(
      "encoder unavailable",
    );
    expect(screen.getByRole("button", { name: "Dictate (Groq)" })).toBeTruthy();
  });
});

describe("insertDictation", () => {
  it("pads with single spaces and appends when no caret is known", () => {
    expect(insertDictation("Hallo", "Welt", null)).toEqual({
      value: "Hallo Welt",
      caret: 10,
    });
    expect(insertDictation("", "Welt", null)).toEqual({
      value: "Welt",
      caret: 4,
    });
    expect(insertDictation("Ab cd", "neu", { start: 3, end: 5 }).value).toBe(
      "Ab neu",
    );
  });
});
