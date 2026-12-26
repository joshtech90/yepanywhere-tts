import { act, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  send: vi.fn(async () => {}),
  startSession: vi.fn(async () => ({
    requestId: "request-1",
    projectId: "project-1",
    sessionId: "new-session",
    provider: "claude",
    serverTimestamp: 1,
  })),
  navigate: vi.fn(),
  fetch: vi.fn(),
}));

vi.mock("./cockpitSend", () => ({ sendCockpitDirectMessage: mocks.send }));
vi.mock("./core/sessionCreation", () => ({
  isFinalCreationRefusal: () => false,
  requestCockpitSessionCreation: mocks.startSession,
}));
vi.mock("../contexts/SourceRuntimeContext", () => ({
  useCurrentSourceRuntime: () => ({
    sourceKey: "local",
    transport: { fetch: mocks.fetch },
  }),
}));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-router-dom")>()),
  useNavigate: () => mocks.navigate,
}));

import { I18nProvider } from "../i18n";
import { UI_KEYS } from "../lib/storageKeys";
import { COCKPIT_HANDOFF_PROMPT } from "./core/handoff";
import type { CockpitLaunchChoices } from "./core/newSession";
import type { CockpitTranscriptEntry } from "./core/sessionDetail";
import type { CockpitComposerSessionPort } from "./useCockpitComposer";
import { useCockpitHandoff } from "./useCockpitHandoff";

function port(
  processState: CockpitComposerSessionPort["processState"],
): CockpitComposerSessionPort {
  return {
    actualSessionId: "session-1",
    isMessageDelivered: () => false,
    addPendingMessage: vi.fn(() => ({ tempId: "temp-1" })),
    permissionMode: "bypassPermissions",
    processState,
    reconnectStream: vi.fn(),
    removePendingMessage: vi.fn(),
    session: null,
    setDeferredMessages: vi.fn(),
    setProcessState: vi.fn(),
    setStatus: vi.fn(),
    status: { owner: "none" },
  } as CockpitComposerSessionPort;
}

const choices = {
  models: [],
  modelInfo: null,
  effortOptions: [],
  thinkingModes: ["off"],
  permissionModes: ["default", "bypassPermissions"],
  supportsPermissionMode: true,
  supportsThinking: false,
  effective: {
    provider: "claude",
    model: "claude-haiku",
    thinkingMode: "off",
    effortLevel: "medium",
    permissionMode: "default",
  },
} as unknown as CockpitLaunchChoices;

function wrapper({ children }: { children: ReactNode }) {
  return (
    <MemoryRouter>
      <I18nProvider>{children}</I18nProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  localStorage.setItem(UI_KEYS.locale, "en");
  mocks.send.mockClear();
  mocks.startSession.mockClear();
  mocks.navigate.mockClear();
});
afterEach(() => vi.clearAllMocks());

const handoffEntries: CockpitTranscriptEntry[] = [
  { kind: "user", key: "u", text: COCKPIT_HANDOFF_PROMPT },
  {
    kind: "assistant",
    key: "a",
    text: [
      {
        id: "t",
        text: "1. Ziel: Tastatur",
        isStreaming: false,
        abortedMidStream: false,
      },
    ],
    thinking: [],
    spokenText: "1. Ziel: Tastatur",
    isStreaming: false,
  },
];

describe("useCockpitHandoff", () => {
  it("opens the earlier session on retry when its reply was lost", async () => {
    mocks.startSession.mockRejectedValueOnce(new TypeError("Failed to fetch"));
    mocks.fetch.mockReset();
    let props = {
      basePath: "",
      entries: [] as CockpitTranscriptEntry[],
      port: port("idle"),
      projectId: "project-1",
      sessionId: "session-1",
      sourceTitle: "Gboard APK patchen",
    };
    const { result, rerender } = renderHook(() => useCockpitHandoff(props), {
      wrapper,
    });
    const runHandoff = async () => {
      await act(() => result.current.start(choices));
      props = { ...props, entries: [], port: port("in-turn") };
      rerender();
      props = { ...props, port: port("idle"), entries: handoffEntries };
      await act(async () => {
        rerender();
      });
    };

    await runHandoff();
    await vi.waitFor(() => expect(result.current.phase).toBe("error"));
    const [, , firstRequest] = mocks.startSession.mock.calls[0] as unknown as [
      unknown,
      string,
      { requestId: string },
    ];
    mocks.fetch.mockRejectedValueOnce(new TypeError("no receipt"));
    mocks.startSession.mockRejectedValueOnce(new TypeError("offline"));
    act(() => result.current.reset());
    await runHandoff();
    expect(result.current.phase).toBe("error");
    expect(mocks.startSession.mock.calls[1]).toEqual(
      mocks.startSession.mock.calls[0],
    );
    expect(mocks.send).toHaveBeenCalledTimes(1);
    mocks.fetch.mockResolvedValueOnce({
      requestId: firstRequest.requestId,
      projectId: "project-1",
      sessionId: "saved-session",
    });

    act(() => result.current.reset());
    await runHandoff();
    await vi.waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith(
        "/cockpit/projects/project-1/sessions/saved-session",
        expect.anything(),
      ),
    );
    expect(mocks.fetch).toHaveBeenCalledWith(
      `/session-creations/${firstRequest.requestId}`,
    );
    expect(mocks.startSession).toHaveBeenCalledTimes(2);
  });

  it("asks the session for a handoff, then starts a new session with it", async () => {
    let props = {
      basePath: "",
      entries: [] as CockpitTranscriptEntry[],
      port: port("idle"),
      projectId: "project-1",
      sessionId: "session-1",
      sourceTitle: "Gboard APK patchen",
    };
    const { result, rerender } = renderHook(() => useCockpitHandoff(props), {
      wrapper,
    });

    await act(() => result.current.start(choices));
    expect(mocks.send).toHaveBeenCalledWith(
      expect.objectContaining({ text: COCKPIT_HANDOFF_PROMPT }),
    );
    expect(result.current.phase).toBe("summarizing");

    props = { ...props, port: port("in-turn") };
    rerender();
    expect(mocks.startSession).not.toHaveBeenCalled();

    props = {
      ...props,
      port: port("idle"),
      entries: [
        { kind: "user", key: "u", text: COCKPIT_HANDOFF_PROMPT },
        {
          kind: "assistant",
          key: "a",
          text: [
            {
              id: "t",
              text: "1. Ziel: Tastatur",
              isStreaming: false,
              abortedMidStream: false,
            },
          ],
          thinking: [],
          spokenText: "1. Ziel: Tastatur",
          isStreaming: false,
        },
      ],
    };
    await act(async () => {
      rerender();
    });

    expect(mocks.startSession).toHaveBeenCalledTimes(1);
    const [, projectId, request] = mocks.startSession.mock
      .calls[0] as unknown as [
      unknown,
      string,
      { message: string; options: { model?: string; mode?: string } },
    ];
    const { message, options } = request;
    expect(projectId).toBe("project-1");
    expect(message).toContain("„Gboard APK patchen“");
    expect(message).toContain("1. Ziel: Tastatur");
    expect(options.model).toBe("claude-haiku");
    expect(options.mode).toBe("bypassPermissions");
    await vi.waitFor(() =>
      expect(mocks.navigate).toHaveBeenCalledWith(
        "/cockpit/projects/project-1/sessions/new-session",
        expect.anything(),
      ),
    );
  });

  it("reports a turn that ends without a handoff after a grace period", async () => {
    vi.useFakeTimers();
    let props = {
      basePath: "",
      entries: [] as CockpitTranscriptEntry[],
      port: port("idle"),
      projectId: "project-1",
      sessionId: "session-1",
      sourceTitle: "Test",
    };
    const { result, rerender } = renderHook(() => useCockpitHandoff(props), {
      wrapper,
    });
    await act(() => result.current.start(choices));
    props = { ...props, port: port("in-turn") };
    rerender();
    props = { ...props, port: port("idle") };
    await act(async () => {
      rerender();
    });

    // The answer may still be on its way into the transcript.
    expect(result.current.phase).toBe("summarizing");
    await act(async () => {
      vi.advanceTimersByTime(20_000);
    });
    expect(result.current.phase).toBe("error");
    expect(mocks.startSession).not.toHaveBeenCalled();
    vi.useRealTimers();
  });

  it("refuses to write into a session another program is driving", async () => {
    const external = {
      ...port("idle"),
      status: { owner: "external" },
    } as CockpitComposerSessionPort;
    const { result } = renderHook(
      () =>
        useCockpitHandoff({
          basePath: "",
          entries: [],
          port: external,
          projectId: "project-1",
          sessionId: "session-1",
          sourceTitle: "Test",
        }),
      { wrapper },
    );

    await act(() => result.current.start(choices));
    expect(mocks.send).not.toHaveBeenCalled();
    expect(result.current.phase).toBe("error");
  });

  const resumeHook = (sessionId: string) =>
    renderHook(
      () =>
        useCockpitHandoff({
          basePath: "",
          entries: [],
          port: { ...port("idle"), actualSessionId: sessionId },
          projectId: "project-1",
          sessionId,
          sourceTitle: "Test",
        }),
      { wrapper },
    );

  it("continues a broken-off session without asking it for anything", async () => {
    mocks.fetch.mockReset();
    mocks.fetch.mockResolvedValueOnce({ transcriptPath: "/logs/a.jsonl" });
    const { result } = resumeHook("resume-1");
    await act(async () => {
      void result.current.resume(choices);
      void result.current.resume(choices);
    });
    expect(mocks.fetch).toHaveBeenCalledTimes(1);
    expect(mocks.fetch).toHaveBeenCalledWith(
      "/sessions/resume-1/native-source",
    );
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.startSession).toHaveBeenCalledTimes(1);
    expect(mocks.startSession).toHaveBeenCalledWith(
      expect.anything(),
      "project-1",
      expect.objectContaining({
        message: expect.stringContaining("/logs/a.jsonl"),
      }),
    );
    expect(mocks.navigate).toHaveBeenCalledWith(
      "/cockpit/projects/project-1/sessions/new-session",
      expect.anything(),
    );
  });

  it("starts nothing when the transcript is gone", async () => {
    mocks.fetch.mockReset();
    mocks.fetch.mockResolvedValueOnce({ transcriptPath: null });
    const { result } = resumeHook("resume-2");
    await act(() => result.current.resume(choices));
    expect(mocks.startSession).not.toHaveBeenCalled();
    expect(result.current.error).toContain("not found");
  });

  it("keeps an unanswered start across leaving the session and other actions", async () => {
    mocks.fetch.mockReset();
    mocks.fetch.mockResolvedValueOnce({ transcriptPath: "/logs/a.jsonl" });
    mocks.startSession.mockRejectedValueOnce(new TypeError("offline"));
    const first = resumeHook("resume-3");
    await act(() => first.result.current.resume(choices));
    expect(first.result.current.phase).toBe("error");
    first.unmount();

    mocks.fetch.mockRejectedValue(new TypeError("offline"));
    const second = resumeHook("resume-3");
    await act(() => second.result.current.start(choices));
    expect(second.result.current.phase).toBe("error");
    expect(mocks.send).not.toHaveBeenCalled();
    expect(mocks.startSession).toHaveBeenCalledTimes(1);

    await act(() => second.result.current.resume(choices));
    expect(mocks.startSession).toHaveBeenCalledTimes(2);
    expect(mocks.startSession.mock.calls[1]).toEqual(
      mocks.startSession.mock.calls[0],
    );
  });

  it("opens the started session when its reply came after leaving", async () => {
    mocks.fetch.mockReset();
    mocks.fetch.mockResolvedValueOnce({ transcriptPath: "/logs/a.jsonl" });
    let reply = (_: unknown) => {};
    mocks.startSession.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          reply = resolve as typeof reply;
        }),
    );
    const first = resumeHook("resume-4");
    await act(async () => {
      void first.result.current.resume(choices);
    });
    first.unmount();
    const started = {
      projectId: "project-1",
      sessionId: "already-started",
      provider: "claude",
    };
    await act(async () => reply(started));
    expect(mocks.navigate).not.toHaveBeenCalled();

    mocks.fetch.mockImplementationOnce(async (path: string) => ({
      ...started,
      requestId: path.split("/").pop(),
    }));
    const second = resumeHook("resume-4");
    await act(() => second.result.current.resume(choices));
    expect(mocks.startSession).toHaveBeenCalledTimes(1);
    expect(mocks.navigate).toHaveBeenCalledWith(
      "/cockpit/projects/project-1/sessions/already-started",
      expect.anything(),
    );
  });

  it("does not continue a session that is still working", async () => {
    const { result } = renderHook(
      () =>
        useCockpitHandoff({
          basePath: "",
          entries: [],
          port: port("in-turn"),
          projectId: "project-1",
          sessionId: "session-1",
          sourceTitle: "Test",
        }),
      { wrapper },
    );
    await act(() => result.current.resume(choices));
    expect(mocks.startSession).not.toHaveBeenCalled();
    expect(result.current.phase).toBe("error");
  });

  it("starts only once when clicked twice", async () => {
    const { result } = renderHook(
      () =>
        useCockpitHandoff({
          basePath: "",
          entries: [],
          port: port("idle"),
          projectId: "project-1",
          sessionId: "session-1",
          sourceTitle: "Test",
        }),
      { wrapper },
    );
    await act(async () => {
      void result.current.start(choices);
      void result.current.start(choices);
    });
    expect(mocks.send).toHaveBeenCalledTimes(1);
  });

  it("lets a pending approval cancel the handoff without a late new session", async () => {
    let props = {
      basePath: "",
      entries: [] as CockpitTranscriptEntry[],
      port: port("idle"),
      projectId: "project-1",
      sessionId: "session-1",
      sourceTitle: "Test",
    };
    const { result, rerender } = renderHook(() => useCockpitHandoff(props), {
      wrapper,
    });
    await act(() => result.current.start(choices));
    props = { ...props, port: port("waiting-input") };
    rerender();
    expect(result.current.phase).toBe("summarizing");

    act(() => result.current.reset());
    expect(result.current.phase).toBe("idle");

    // The approved turn later finishes with a complete handoff answer.
    props = {
      ...props,
      port: port("idle"),
      entries: [
        { kind: "user", key: "u", text: COCKPIT_HANDOFF_PROMPT },
        {
          kind: "assistant",
          key: "a",
          text: [
            {
              id: "t",
              text: "1. Ziel: Tastatur",
              isStreaming: false,
              abortedMidStream: false,
            },
          ],
          thinking: [],
          spokenText: "1. Ziel: Tastatur",
          isStreaming: false,
        },
      ],
    };
    await act(async () => {
      rerender();
    });
    expect(mocks.startSession).not.toHaveBeenCalled();

    // A fresh handoff can be started afterwards.
    await act(() => result.current.start(choices));
    expect(mocks.send).toHaveBeenCalledTimes(2);
  });
});
