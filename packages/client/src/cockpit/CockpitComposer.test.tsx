import "../../test/cockpitActWarnings";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { UrlProjectId } from "@yep-anywhere/shared";
import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api } from "../api/client";
import { I18nProvider } from "../i18n";
import { BROWSER_LOCAL_KEYS, UI_KEYS } from "../lib/storageKeys";
import {
  CockpitAttachmentDropCue,
  useCockpitAttachmentDropTarget,
} from "./CockpitAttachmentDropTarget";
import { CockpitComposer } from "./CockpitComposer";
import { COCKPIT_UPLOAD_STALL_MS } from "./useCockpitComposer";
import {
  cockpitComposerDraftKey,
  rememberCockpitPrompt,
  writeCockpitComposerDraft,
} from "./core/composer";
import type { CockpitComposerSessionPort } from "./useCockpitComposer";

const runtime = vi.hoisted(() => ({
  sourceKey: "local",
  transport: {
    fetch: vi.fn(),
    upload: vi.fn(),
    uploadStagedAttachment: vi.fn(),
  },
}));

vi.mock("../contexts/SourceRuntimeContext", () => ({
  useCurrentSourceRuntime: () => runtime,
}));

vi.mock("../hooks/useProviders", () => ({
  useProviders: () => ({
    providers: [
      {
        name: "codex",
        displayName: "Codex",
        installed: true,
        authenticated: true,
        enabled: true,
        supportsSteering: true,
      },
    ],
  }),
}));

vi.mock("../hooks/useAttachmentUploadQuality", () => ({
  useAttachmentUploadQuality: () => ["sd", vi.fn()],
  getAttachmentUploadProfile: () => ({
    maxLongEdge: 1024,
    maxBytes: 3 * 1024 * 1024,
    quality: 90,
  }),
}));

function sessionPort(
  overrides: Partial<CockpitComposerSessionPort> = {},
): CockpitComposerSessionPort {
  return {
    actualSessionId: "session-1",
    addPendingMessage: vi.fn(() => ({ tempId: "temp-1" })),
    isMessageDelivered: () => false,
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
    ...overrides,
  };
}

function composer(
  port = sessionPort(),
  projectId = "project-1",
  sessionId = "session-1",
) {
  return (
    <I18nProvider>
      <CockpitComposer
        projectId={projectId}
        sessionId={sessionId}
        sessionPort={port}
      />
    </I18nProvider>
  );
}

function DropSurface() {
  const attachRef = useRef<((files: File[]) => void) | null>(null);
  const drop = useCockpitAttachmentDropTarget((files) =>
    attachRef.current?.(files),
  );
  const { onPaste: _paste, ...handlers } = drop.handlers;
  return (
    <I18nProvider>
      <div {...handlers}>
        <p>Transcript</p>
        <CockpitAttachmentDropCue
          label="Drop files to attach"
          visible={drop.draggingFiles}
        />
        <CockpitComposer
          dropTargetRef={attachRef}
          projectId="project-1"
          sessionId="session-1"
          sessionPort={sessionPort()}
        />
      </div>
    </I18nProvider>
  );
}

afterEach(cleanup);
beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(UI_KEYS.locale, "en");
  vi.restoreAllMocks();
  runtime.transport.upload.mockReset();
  runtime.transport.uploadStagedAttachment.mockReset();
  runtime.transport.fetch.mockReset();
});

function openPromptHistory() {
  fireEvent.click(screen.getByRole("button", { name: "Add to message" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Previous prompts" }));
}

describe("Cockpit composer", () => {
  it("opens the file picker from the add menu while keeping history reachable", () => {
    const view = render(composer());
    const file =
      view.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!file) throw new Error("Missing file input");
    const chooseFile = vi.spyOn(file, "click").mockImplementation(() => {});
    fireEvent.click(screen.getByRole("button", { name: "Add to message" }));
    expect(
      screen.getByRole("menuitem", { name: "Previous prompts" }),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole("menuitem", { name: "Attach file" }));
    expect(chooseFile).toHaveBeenCalledOnce();
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("acknowledges every sequential character while parent updates continue", () => {
    const port = sessionPort();
    const view = render(composer(port));
    const input = screen.getByRole("textbox", {
      name: "Send a message to resume...",
    }) as HTMLTextAreaElement;
    let value = "";

    for (const character of "quiet draft") {
      value += character;
      const startedAt = performance.now();
      fireEvent.change(input, { target: { value } });
      view.rerender(composer({ ...port, status: { owner: "none" } }));
      expect(input.value).toBe(value);
      expect(performance.now() - startedAt).toBeLessThan(100);
    }
  });

  it("sends only on a plain desktop Enter outside keyboard composition", async () => {
    runtime.transport.fetch.mockResolvedValue({
      processId: "process-1",
      permissionMode: "default",
      modeVersion: 1,
      serverTimestamp: 0,
    });
    render(composer());
    const input = screen.getByRole("textbox");
    fireEvent.change(input, { target: { value: "Keep this draft safe." } });

    fireEvent.keyDown(input, { key: "Enter", isComposing: true });
    fireEvent.keyDown(input, { key: "Enter", keyCode: 229 });
    fireEvent.keyDown(input, { key: "Enter", repeat: true });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });
    expect(runtime.transport.fetch).not.toHaveBeenCalled();

    vi.spyOn(window, "matchMedia").mockImplementation(
      (query) =>
        ({
          matches: query === "(pointer: coarse)",
        }) as MediaQueryList,
    );
    fireEvent.keyDown(input, { key: "Enter" });
    expect(runtime.transport.fetch).not.toHaveBeenCalled();

    vi.mocked(window.matchMedia).mockImplementation(
      (query) => ({ media: query, matches: false }) as MediaQueryList,
    );
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() =>
      expect(runtime.transport.fetch).toHaveBeenCalledTimes(1),
    );
  });

  it("resumes through the mounted source with the session's own thinking", async () => {
    localStorage.setItem(BROWSER_LOCAL_KEYS.thinkingMode, "off");
    localStorage.setItem(BROWSER_LOCAL_KEYS.showThinking, "off");
    const globalResume = vi
      .spyOn(api, "resumeSession")
      .mockRejectedValue(new Error("wrong source"));
    runtime.transport.fetch.mockResolvedValue({
      processId: "process-source-a",
      permissionMode: "default",
      modeVersion: 1,
      serverTimestamp: 0,
    });
    render(composer());

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Keep this on source A." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() =>
      expect(runtime.transport.fetch).toHaveBeenCalledTimes(1),
    );
    expect(runtime.transport.fetch.mock.calls[0]?.[0]).toBe(
      "/projects/project-1/sessions/session-1/resume",
    );
    const body = JSON.parse(
      String(runtime.transport.fetch.mock.calls[0]?.[1]?.body),
    );
    expect(body).not.toHaveProperty("thinking");
    expect(body).not.toHaveProperty("showThinking");
    expect(globalResume).not.toHaveBeenCalled();
  });

  it.each([
    { action: "Send", status: 404, processState: "idle" as const },
    { action: "Queue message", status: 410, processState: "in-turn" as const },
  ])(
    "resumes with the message when the owned process ended unnoticed ($action)",
    async ({ action, status, processState }) => {
      const gone = Object.assign(new Error(`API error: ${status}`), { status });
      runtime.transport.fetch
        .mockRejectedValueOnce(gone)
        .mockResolvedValueOnce({
          processId: "process-2",
          permissionMode: "default",
          modeVersion: 2,
          serverTimestamp: 0,
        });
      const port = sessionPort({
        processState,
        status: { owner: "self", processId: "process-1" },
      });
      render(composer(port));
      const input = screen.getByRole("textbox") as HTMLTextAreaElement;
      expect(input.hasAttribute("placeholder")).toBe(false);
      expect(input.getAttribute("aria-label")).toBeTruthy();

      fireEvent.change(input, { target: { value: "Still deliver this." } });
      fireEvent.click(screen.getByRole("button", { name: action }));

      await waitFor(() => expect(input.value).toBe(""));
      expect(runtime.transport.fetch.mock.calls.map((call) => call[0])).toEqual(
        [
          "/sessions/session-1/messages",
          "/projects/project-1/sessions/session-1/resume",
        ],
      );
      const body = JSON.parse(
        String(runtime.transport.fetch.mock.calls[1]?.[1]?.body),
      );
      expect(body.message).toBe("Still deliver this.");
      expect(body.tempId).toBeTruthy();
      expect(port.setStatus).toHaveBeenCalledWith(
        expect.objectContaining({ owner: "self", processId: "process-2" }),
      );
      expect(port.removePendingMessage).not.toHaveBeenCalled();
      expect(screen.queryByRole("alert")).toBeNull();
    },
  );

  it("moves a message refused by a cold session into its new session", async () => {
    runtime.transport.fetch
      .mockRejectedValueOnce(
        Object.assign(new Error("gone cold"), {
          status: 403,
          reason: "stale-session",
          staleRedirect: "stale-handoff",
        }),
      )
      .mockResolvedValueOnce({ projectId: "project-1", sessionId: "next" });
    const openSession = vi.fn();
    const port = sessionPort();
    render(
      <I18nProvider>
        <CockpitComposer
          openSession={openSession}
          projectId="project-1"
          sessionId="session-1"
          sessionPort={port}
        />
      </I18nProvider>,
    );
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;

    fireEvent.change(input, { target: { value: "Carry on." } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() =>
      expect(openSession).toHaveBeenCalledWith("project-1", "next"),
    );
    expect(runtime.transport.fetch.mock.calls[1]?.[0]).toBe(
      "/projects/project-1/sessions/session-1/stale-handoff",
    );
    expect(port.removePendingMessage).toHaveBeenCalledWith("temp-1");
    expect(input.value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("counts a message the session already shows as sent when its reply is lost", async () => {
    runtime.transport.fetch.mockRejectedValueOnce(new Error("Failed to fetch"));
    const port = sessionPort({ isMessageDelivered: () => true });
    render(composer(port));
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;

    fireEvent.change(input, { target: { value: "Only once." } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await waitFor(() => expect(input.value).toBe(""));
    expect(runtime.transport.fetch).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("never resumes a session another program controls", async () => {
    runtime.transport.fetch.mockRejectedValueOnce(
      Object.assign(new Error("API error: 404"), { status: 404 }),
    );
    const port = sessionPort({ status: { owner: "external" } });
    render(composer(port));
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;

    fireEvent.change(input, { target: { value: "Not behind its back." } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));

    await screen.findByRole("alert");
    expect(runtime.transport.fetch).toHaveBeenCalledTimes(1);
    expect(input.value).toBe("Not behind its back.");
  });

  it("keeps new input added while the previous send is pending", async () => {
    let finishSend:
      | ((result: {
          processId: string;
          permissionMode: "default";
          modeVersion: number;
        }) => void)
      | undefined;
    runtime.transport.fetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSend = resolve;
        }),
    );
    runtime.transport.upload.mockResolvedValue({
      id: "upload-next",
      originalName: "next.txt",
      name: "upload-next-next.txt",
      path: "/demo/uploads/upload-next-next.txt",
      size: 10,
      mimeType: "text/plain",
    });
    const view = render(composer());
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;
    const fileInput =
      view.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!fileInput) throw new Error("file input missing");

    fireEvent.change(input, { target: { value: "Send this first." } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(runtime.transport.fetch).toHaveBeenCalledTimes(1),
    );

    fireEvent.change(input, {
      target: { value: "Keep this as the next draft." },
    });
    fireEvent.change(fileInput, {
      target: { files: [new File(["next input"], "next.txt")] },
    });
    await screen.findByText("next.txt");
    await act(async () => {
      finishSend?.({
        processId: "process-1",
        permissionMode: "default",
        modeVersion: 1,
      });
      await Promise.resolve();
    });

    expect(input.value).toBe("Keep this as the next draft.");
    expect(screen.getByText("next.txt")).toBeTruthy();
    expect(
      localStorage.getItem(
        cockpitComposerDraftKey("local", "project-1", "session-1"),
      ),
    ).toBe("Keep this as the next draft.");
  });

  it("keeps a re-edited draft even when it matches the submitted text again", async () => {
    let finishSend:
      | ((result: {
          processId: string;
          permissionMode: "default";
          modeVersion: number;
        }) => void)
      | undefined;
    runtime.transport.fetch.mockImplementation(
      () =>
        new Promise((resolve) => {
          finishSend = resolve;
        }),
    );
    render(composer());
    const input = screen.getByRole("textbox") as HTMLTextAreaElement;

    fireEvent.change(input, { target: { value: "Repeat this prompt." } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await waitFor(() =>
      expect(runtime.transport.fetch).toHaveBeenCalledTimes(1),
    );

    fireEvent.change(input, { target: { value: "Temporary next draft." } });
    fireEvent.change(input, { target: { value: "Repeat this prompt." } });
    await act(async () => {
      finishSend?.({
        processId: "process-1",
        permissionMode: "default",
        modeVersion: 1,
      });
      await Promise.resolve();
    });

    expect(input.value).toBe("Repeat this prompt.");
    expect(
      localStorage.getItem(
        cockpitComposerDraftKey("local", "project-1", "session-1"),
      ),
    ).toBe("Repeat this prompt.");
  });

  it("uses steering and keeps queue as an explicit alternative", async () => {
    localStorage.setItem(BROWSER_LOCAL_KEYS.thinkingMode, "off");
    localStorage.setItem(BROWSER_LOCAL_KEYS.showThinking, "off");
    runtime.transport.fetch.mockResolvedValue({
      queued: true,
      deferred: true,
      deferredMessages: [],
      serverTimestamp: Date.now(),
    });
    const port = sessionPort({
      processState: "in-turn",
      status: { owner: "self", processId: "process-1" },
    });
    render(composer(port));

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Add one concise example." },
    });
    fireEvent.click(screen.getByRole("button", { name: "Queue message" }));

    await waitFor(() =>
      expect(runtime.transport.fetch).toHaveBeenCalledTimes(1),
    );
    const request = runtime.transport.fetch.mock.calls[0];
    const body = JSON.parse(String(request?.[1]?.body));
    expect(body.deferred).toBe(true);
    expect(body).not.toHaveProperty("thinking");
    expect(body).not.toHaveProperty("showThinking");
    expect(body.messageMetadata).toMatchObject({
      deliveryIntent: "deferred",
    });
  });

  it("queues with Ctrl+Enter while preserving ordinary draft input", async () => {
    runtime.transport.fetch.mockResolvedValue({
      queued: true,
      deferred: true,
      deferredMessages: [],
      serverTimestamp: Date.now(),
    });
    render(
      composer(
        sessionPort({
          processState: "in-turn",
          status: { owner: "self", processId: "process-1" },
        }),
      ),
    );
    const input = screen.getByRole("textbox");
    fireEvent.change(input, {
      target: { value: "Queue this fictional note." },
    });
    fireEvent.keyDown(input, { key: "Enter", ctrlKey: true });

    await waitFor(() =>
      expect(runtime.transport.fetch).toHaveBeenCalledTimes(1),
    );
    const request = runtime.transport.fetch.mock.calls[0];
    const body = JSON.parse(String(request?.[1]?.body));
    expect(body.deferred).toBe(true);
    expect(body).not.toHaveProperty("thinking");
    expect(body).not.toHaveProperty("showThinking");
    expect(body.messageMetadata).toMatchObject({
      deliveryIntent: "deferred",
    });
  });

  it("shows an upload failure and retries through the existing transport", async () => {
    runtime.transport.upload
      .mockRejectedValueOnce(new Error("preview upload unavailable"))
      .mockResolvedValueOnce({
        id: "upload-1",
        originalName: "notes.txt",
        name: "upload-1-notes.txt",
        path: "/demo/uploads/upload-1-notes.txt",
        size: 12,
        mimeType: "text/plain",
      });
    const view = render(composer());
    const input =
      view.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("file input missing");

    fireEvent.change(input, {
      target: {
        files: [new File(["demo"], "notes.txt", { type: "text/plain" })],
      },
    });

    expect(await screen.findByText("preview upload unavailable")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(runtime.transport.upload).toHaveBeenCalledTimes(2),
    );
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull(),
    );
  });

  it("uploads files pasted or dropped on the composer", async () => {
    runtime.transport.upload.mockResolvedValue({
      id: "upload-1",
      originalName: "notes.txt",
      name: "upload-1-notes.txt",
      path: "/demo/uploads/upload-1-notes.txt",
      size: 8,
      mimeType: "text/plain",
    });
    render(composer());
    const input = screen.getByRole("textbox");
    const pasted = new File(["invented"], "pasted.txt", {
      type: "text/plain",
    });
    const dropped = new File(["invented"], "dropped.txt", {
      type: "text/plain",
    });

    fireEvent.paste(input, {
      clipboardData: {
        items: [{ getAsFile: () => pasted, kind: "file" }],
      },
    });
    fireEvent.dragEnter(input, {
      dataTransfer: {
        dropEffect: "none",
        files: [dropped],
        types: ["Files"],
      },
    });
    expect(screen.getByText("Drop files to attach")).toBeTruthy();
    fireEvent.drop(input, {
      dataTransfer: {
        dropEffect: "copy",
        files: [dropped],
        types: ["Files"],
      },
    });

    await waitFor(() =>
      expect(runtime.transport.upload).toHaveBeenCalledTimes(2),
    );
    expect(screen.getByText("pasted.txt")).toBeTruthy();
    expect(screen.getByText("dropped.txt")).toBeTruthy();
  });

  it("takes files dropped anywhere on a surrounding session surface", async () => {
    runtime.transport.upload.mockResolvedValue({
      id: "upload-1",
      originalName: "dropped.txt",
      name: "upload-1-dropped.txt",
      path: "/demo/uploads/upload-1-dropped.txt",
      size: 8,
      mimeType: "text/plain",
    });
    render(<DropSurface />);
    const dropped = new File(["invented"], "dropped.txt", {
      type: "text/plain",
    });
    const dataTransfer = {
      dropEffect: "none",
      files: [dropped],
      types: ["Files"],
    };

    // Over the input the surface shows its one cue; the composer adds none.
    fireEvent.dragEnter(screen.getByRole("textbox"), { dataTransfer });
    expect(screen.getAllByText("Drop files to attach")).toHaveLength(1);
    fireEvent.dragLeave(screen.getByRole("textbox"), { dataTransfer });

    fireEvent.dragEnter(screen.getByText("Transcript"), { dataTransfer });
    fireEvent.drop(screen.getByText("Transcript"), { dataTransfer });

    await waitFor(() =>
      expect(runtime.transport.upload).toHaveBeenCalledTimes(1),
    );
    expect(screen.getByText("dropped.txt")).toBeTruthy();
    expect(screen.queryByText("Drop files to attach")).toBeNull();
  });

  it("aborts an in-flight upload when its attachment is removed", async () => {
    let observedSignal: AbortSignal | undefined;
    runtime.transport.upload.mockImplementation(
      (_projectId, _sessionId, _file, options) =>
        new Promise((_resolve, reject) => {
          observedSignal = options?.signal;
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("cancelled", "AbortError")),
          );
        }),
    );
    const view = render(composer());
    const input =
      view.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("file input missing");

    fireEvent.change(input, {
      target: {
        files: [new File(["demo"], "draft.txt", { type: "text/plain" })],
      },
    });
    await waitFor(() => expect(runtime.transport.upload).toHaveBeenCalled());
    fireEvent.click(screen.getByRole("button", { name: "Remove draft.txt" }));

    expect(observedSignal?.aborted).toBe(true);
    expect(screen.queryByText("draft.txt")).toBeNull();
  });

  it("gives up a stalled upload so a sleeping host cannot block sending", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let observedSignal: AbortSignal | undefined;
    runtime.transport.upload.mockImplementation(
      (_projectId, _sessionId, _file, options) =>
        new Promise((_resolve, reject) => {
          observedSignal = options?.signal;
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("cancelled", "AbortError")),
          );
        }),
    );
    const view = render(composer());
    const input =
      view.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("file input missing");

    fireEvent.change(input, {
      target: {
        files: [new File(["demo"], "asleep.txt", { type: "text/plain" })],
      },
    });
    await waitFor(() => expect(runtime.transport.upload).toHaveBeenCalled());
    await act(async () => {
      vi.advanceTimersByTime(COCKPIT_UPLOAD_STALL_MS + 100);
    });

    expect(observedSignal?.aborted).toBe(true);
    await waitFor(() =>
      expect(screen.getByText(/No connection to the computer/)).toBeDefined(),
    );
    expect(screen.getByRole("button", { name: "Try again" })).toBeDefined();
    vi.useRealTimers();
  });

  it("ignores a stalled attempt that answers late after a retry", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const late: Array<(file: unknown) => void> = [];
    runtime.transport.upload.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          late.push(resolve); // never settles by itself, like a sleeping host
        }),
    );
    runtime.transport.upload.mockImplementationOnce(async () => ({
      id: "second",
      originalName: "slow.txt",
      name: "slow.txt",
      path: "/tmp/slow.txt",
      size: 4,
      mimeType: "text/plain",
    }));
    const view = render(composer());
    const input =
      view.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("file input missing");
    fireEvent.change(input, {
      target: {
        files: [new File(["demo"], "slow.txt", { type: "text/plain" })],
      },
    });
    await waitFor(() => expect(runtime.transport.upload).toHaveBeenCalled());
    await act(async () => {
      vi.advanceTimersByTime(COCKPIT_UPLOAD_STALL_MS + 100);
    });
    fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(
        view.container.querySelector('li[data-status="ready"]'),
      ).not.toBeNull(),
    );

    await act(async () => {
      late[0]?.({ id: "first" });
    });
    expect(
      view.container.querySelector('li[data-status="ready"]'),
    ).not.toBeNull();
    expect(screen.queryByText(/No connection to the computer/)).toBeNull();
    vi.useRealTimers();
  });

  it("isolates drafts and uploads when the session identity changes", async () => {
    let observedSignal: AbortSignal | undefined;
    runtime.transport.upload.mockImplementation(
      (_projectId, _sessionId, _file, options) =>
        new Promise((_resolve, reject) => {
          observedSignal = options?.signal;
          options?.signal?.addEventListener("abort", () =>
            reject(new DOMException("cancelled", "AbortError")),
          );
        }),
    );
    writeCockpitComposerDraft(
      cockpitComposerDraftKey("local", "project-1", "session-2"),
      "Draft for session two",
    );
    const view = render(composer());
    const input =
      view.container.querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error("file input missing");

    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "Draft for session one" },
    });
    fireEvent.change(input, {
      target: { files: [new File(["demo"], "session-one.txt")] },
    });
    await waitFor(() => expect(runtime.transport.upload).toHaveBeenCalled());

    view.rerender(
      composer(
        sessionPort({ actualSessionId: "session-2" }),
        "project-1",
        "session-2",
      ),
    );

    expect(observedSignal?.aborted).toBe(true);
    expect(screen.queryByText("session-one.txt")).toBeNull();
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "Draft for session two",
    );
  });

  it("recalls frequent source-local prompts into the draft without sending", () => {
    rememberCockpitPrompt("local", "Summarize the fictional release notes.");
    rememberCockpitPrompt("local", "Summarize the fictional release notes.");
    render(composer());

    openPromptHistory();
    expect(screen.getByText("Frequently used")).toBeTruthy();
    const promptButton = screen.getAllByRole("button", {
      name: /Summarize the fictional release notes/,
    })[0];
    if (!promptButton) throw new Error("prompt button missing");
    fireEvent.click(promptButton);

    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "Summarize the fictional release notes.",
    );
  });

  it("filters prompt history immediately while typing", () => {
    rememberCockpitPrompt("local", "Review the fictional launch checklist.");
    rememberCockpitPrompt("local", "Summarize the fictional release notes.");
    render(composer());

    openPromptHistory();
    const filter = screen.getByRole("searchbox", {
      name: "Filter prompt history",
    }) as HTMLInputElement;
    expect(document.activeElement).toBe(filter);
    let value = "";

    for (const character of "launch") {
      value += character;
      const startedAt = performance.now();
      fireEvent.change(filter, { target: { value } });
      expect(filter.value).toBe(value);
      expect(performance.now() - startedAt).toBeLessThan(100);
    }

    expect(
      screen.getByRole("button", {
        name: "Review the fictional launch checklist.",
      }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", {
        name: "Summarize the fictional release notes.",
      }),
    ).toBeNull();

    fireEvent.change(filter, { target: { value: "absent" } });
    expect(screen.getByRole("status").textContent).toBe(
      "No saved prompts match this filter.",
    );
  });

  it("moves between filtered prompt-history results with arrow keys", () => {
    rememberCockpitPrompt("local", "Review the fictional launch checklist.");
    rememberCockpitPrompt("local", "Review the fictional release notes.");
    render(composer());

    openPromptHistory();
    const filter = screen.getByRole("searchbox", {
      name: "Filter prompt history",
    });
    fireEvent.change(filter, { target: { value: "Review" } });
    const first = screen.getByRole("button", {
      name: "Review the fictional release notes.",
    });
    const second = screen.getByRole("button", {
      name: "Review the fictional launch checklist.",
    });

    const arrowUp = new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key: "ArrowUp",
    });
    fireEvent(filter, arrowUp);
    expect(arrowUp.defaultPrevented).toBe(false);
    expect(document.activeElement).toBe(filter);

    fireEvent.keyDown(filter, { key: "ArrowDown" });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(first, { key: "ArrowDown" });
    expect(document.activeElement).toBe(second);

    fireEvent.keyDown(second, { key: "ArrowUp" });
    fireEvent.keyDown(first, { key: "ArrowUp" });
    expect(document.activeElement).toBe(filter);
  });

  it("returns focus to the composer after removing the last saved prompt", () => {
    rememberCockpitPrompt("local", "Review the fictional launch checklist.");
    render(composer());
    const composerInput = screen.getByRole("textbox", {
      name: "Send a message to resume...",
    });

    openPromptHistory();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Remove prompt: Review the fictional launch checklist.",
      }),
    );

    expect(screen.queryByRole("dialog", { name: "Recent prompts" })).toBeNull();
    expect(document.activeElement).toBe(composerInput);
  });

  it("puts a chosen earlier prompt into the message field with focus", () => {
    rememberCockpitPrompt("local", "Review the fictional launch checklist.");
    render(composer());
    const composerInput = screen.getByRole("textbox", {
      name: "Send a message to resume...",
    }) as HTMLTextAreaElement;

    openPromptHistory();
    fireEvent.click(
      screen.getByRole("button", {
        name: "Review the fictional launch checklist.",
      }),
    );

    expect(screen.queryByRole("dialog", { name: "Recent prompts" })).toBeNull();
    expect(composerInput.value).toBe("Review the fictional launch checklist.");
    expect(document.activeElement).toBe(composerInput);
  });

  it("dismisses prompt history without leaking Escape to global shortcuts", () => {
    rememberCockpitPrompt("local", "Review the fictional launch checklist.");
    render(composer());
    const trigger = screen.getByRole("button", { name: "Add to message" });

    openPromptHistory();
    const dialog = screen.getByRole("dialog", { name: "Recent prompts" });
    expect(
      screen.getByRole("button", {
        name: "Review the fictional launch checklist.",
      }),
    ).toBeTruthy();
    const filter = screen.getByRole("searchbox", {
      name: "Filter prompt history",
    });
    expect(document.activeElement).toBe(filter);
    const escapeEvent = new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key: "Escape",
    });
    fireEvent(filter, escapeEvent);

    expect(escapeEvent.defaultPrevented).toBe(true);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    openPromptHistory();
    const reopened = screen.getByRole("dialog", { name: "Recent prompts" });
    const input = screen.getByRole("textbox");
    input.focus();
    const globalEscape = vi.fn();
    document.addEventListener("keydown", globalEscape);
    const escapedOutside = new KeyboardEvent("keydown", {
      bubbles: true,
      cancelable: true,
      key: "Escape",
    });
    fireEvent(input, escapedOutside);
    document.removeEventListener("keydown", globalEscape);
    expect(escapedOutside.defaultPrevented).toBe(true);
    expect(globalEscape).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(trigger);

    openPromptHistory();
    const reopenedForPointer = screen.getByRole("dialog", {
      name: "Recent prompts",
    });
    input.focus();
    fireEvent.mouseDown(input);
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(input);
    expect(dialog.isConnected).toBe(false);
    expect(reopened.isConnected).toBe(false);
    expect(reopenedForPointer.isConnected).toBe(false);
  });
});

describe("Cockpit composer send completion ownership", () => {
  it("preserves a newer persisted draft after leaving and reopening a pending send", async () => {
    let resolveSend!: (value: unknown) => void;
    runtime.transport.fetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        }),
    );
    const first = render(composer());
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "submitted" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    first.unmount();
    const second = render(composer());
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "new unsent draft" },
    });
    await act(async () => {
      resolveSend({
        processId: "p1",
        permissionMode: "default",
        modeVersion: 1,
      });
    });
    second.unmount();
    render(composer());
    expect((screen.getByRole("textbox") as HTMLTextAreaElement).value).toBe(
      "new unsent draft",
    );
  });

  it("clears the sent text from a composer reopened before the send finished", async () => {
    let resolveSend!: (value: unknown) => void;
    runtime.transport.fetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSend = resolve;
        }),
    );
    const first = render(composer());
    fireEvent.change(screen.getByRole("textbox"), {
      target: { value: "submitted" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    first.unmount();
    render(composer());
    const reopened = screen.getByRole("textbox") as HTMLTextAreaElement;
    expect(reopened.value).toBe("submitted");

    await act(async () => {
      resolveSend({
        processId: "p1",
        permissionMode: "default",
        modeVersion: 1,
      });
    });

    // Still showing it would invite sending the same message twice.
    expect(reopened.value).toBe("");
  });
});
