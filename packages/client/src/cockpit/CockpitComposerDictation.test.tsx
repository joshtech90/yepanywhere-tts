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
import { UI_KEYS } from "../lib/storageKeys";
import { CockpitComposer } from "./CockpitComposer";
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
vi.mock("../lib/speechProviders/YaServerProvider", () => ({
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

function renderComposer(sessionPort = port) {
  return render(
    <I18nProvider>
      <CockpitComposer
        projectId="project-1"
        sessionId="session-1"
        sessionPort={sessionPort}
      />
    </I18nProvider>,
  );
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

  it("steers with the spoken and typed text and disables sending during transcription", async () => {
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
    fireEvent.click(primary);
    expect(primary.disabled).toBe(true);
    fireEvent.click(primary);
    expect(mocks.fetch).not.toHaveBeenCalled();
    expect(mocks.transcribe).toHaveBeenCalledTimes(1);
    fireEvent.change(input, { target: { value: "Look at both" } });
    await act(async () => answer({ text: "projects" }));
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    const [url, init] = mocks.fetch.mock.calls[0] ?? [];
    expect(url).toBe("/sessions/session-1/messages");
    expect(JSON.parse(init.body)).toMatchObject({
      message: "Look at both projects",
      messageMetadata: { deliveryIntent: "steer" },
    });
    expect(input.value).toBe("");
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
