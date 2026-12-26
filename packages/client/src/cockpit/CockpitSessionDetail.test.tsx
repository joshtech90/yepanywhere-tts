import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import type { UrlProjectId } from "@yep-anywhere/shared";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { UI_KEYS } from "../lib/storageKeys";
import { buildSessionDetailRenderItems } from "../lib/sessionDetail/renderItems";
import { CockpitDrawerOpenerProvider } from "./CockpitMobileDrawer";
import { CockpitSessionDetail } from "./CockpitSessionDetail";
import { createCockpitTranscriptEntries } from "./core/sessionDetail";
import { createCockpitToolDisplay } from "./core/toolDisplay";
import type { CockpitSessionDetailData } from "./useCockpitSessionDetail";

const detailMocks = vi.hoisted(() => ({
  data: null as CockpitSessionDetailData | null,
  sourceKey: "local",
  transport: {
    capabilities: { sameOriginUrls: true },
    fetch: vi.fn(async () => ({ session: {}, ownership: { owner: "none" } })),
    status: {
      getSnapshot: () => ({ state: "ready", channels: [] }),
      subscribe: () => () => {},
    },
  },
}));

vi.mock("../contexts/SourceRuntimeContext", () => ({
  useCurrentSourceRuntime: () => ({
    sourceKey: detailMocks.sourceKey,
    transport: detailMocks.transport,
  }),
}));

vi.mock("../hooks/useServerSettings", () => ({
  useServerSettings: () => ({ settings: null }),
}));

vi.mock("./useCockpitSessionDetail", () => ({
  useCockpitSessionDetail: () => detailMocks.data,
}));

vi.mock("../hooks/useVersion", () => ({
  useVersion: () => ({ version: null }),
  useRetainedVersionInfo: () => null,
}));

vi.mock("../hooks/useProviders", () => ({
  useProviders: () => ({ providers: [] }),
}));

function detailData(
  overrides: Partial<CockpitSessionDetailData> = {},
): CockpitSessionDetailData {
  return {
    attention: {
      interruptible: false,
      request: null,
      respond: vi.fn(async () => ({ kind: "accepted" as const })),
      stop: vi.fn(async () => ({ kind: "accepted" as const })),
    },
    composer: {
      actualSessionId: "session-1",
      isMessageDelivered: () => false,
      addPendingMessage: vi.fn(() => ({ tempId: "temp-1" })),
      permissionMode: "default",
      processState: "idle",
      reconnectStream: vi.fn(),
      removePendingMessage: vi.fn(),
      session: null,
      setDeferredMessages: vi.fn(),
      setProcessState: vi.fn(),
      setStatus: vi.fn(),
      status: { owner: "none" },
    },
    entries: [
      {
        kind: "user",
        key: "local-user-1",
        text: "Prepare the release summary.",
        timestamp: "2026-09-24T09:00:00.000Z",
      },
      {
        kind: "assistant",
        key: "local-assistant-1",
        text: [
          {
            id: "text-1",
            text: "### Release summary\n\nEverything is ready.",
            augmentHtml: "<h3>Release summary</h3><p>Everything is ready.</p>",
            isStreaming: false,
            abortedMidStream: false,
          },
        ],
        thinking: [
          {
            id: "thinking-1",
            text: "Check the evidence before summarizing.",
            status: "complete",
          },
        ],
        spokenText: "Release summary. Everything is ready.",
        isStreaming: false,
        timestamp: "2026-09-24T09:00:01.000Z",
      },
    ],
    error: null,
    hasOlderMessages: true,
    latestTurnAborted: false,
    loadOlderMessages: vi.fn(async () => {}),
    loading: false,
    loadingOlder: false,
    outgoing: [],
    processState: "idle",
    reloadSession: vi.fn(),
    refreshSessionMetadata: vi.fn(async () => {}),
    restoredFromSnapshot: true,
    session: {
      id: "session-1",
      projectId: "project-1" as UrlProjectId,
      projectName: "Atlas",
      title: "Release summary",
      fullTitle: "Release summary",
      createdAt: "2026-09-24T09:00:00.000Z",
      updatedAt: "2026-09-24T09:00:01.000Z",
      messageCount: 2,
      ownership: { owner: "none" },
      provider: "claude",
      model: "claude-sonnet-4-5",
    },
    sessionUpdatesConnected: false,
    sessionUpdatesResubscribing: false,
    setSessionTitle: vi.fn(),
    status: { owner: "none" },
    workingElsewhere: false,
    ...overrides,
  };
}

function detailTree(
  basePath = "",
  renameSession?: (id: string, title: string) => Promise<boolean>,
) {
  return (
    <MemoryRouter
      initialEntries={["/cockpit/projects/project-1/sessions/session-1"]}
    >
      <I18nProvider>
        <CockpitSessionDetail
          basePath={basePath}
          projectId="project-1"
          projectPath="/work/projects/atlas"
          renameSession={renameSession}
          sessionId="session-1"
          shellKind="empty"
        />
      </I18nProvider>
    </MemoryRouter>
  );
}

function renderDetail(basePath = "") {
  return render(detailTree(basePath));
}

afterEach(cleanup);
beforeEach(() => {
  localStorage.setItem(UI_KEYS.locale, "en");
  detailMocks.sourceKey = "local";
  detailMocks.data = detailData();
});

describe("Cockpit session detail", () => {
  it.each([
    {
      basePath: "",
      kind: "project-file",
      href: "/projects/project-1/file?path=report.md",
      expected: "/projects/project-1/file?path=report.md",
    },
    {
      basePath: "/-/relay/studio",
      kind: "project-file",
      href: "/projects/project-1/file?path=report.md",
      expected: "/-/relay/studio/projects/project-1/file?path=report.md",
    },
    {
      basePath: "",
      kind: "local-file",
      href: "/api/local-file?path=%2Ftmp%2Freport.md&render=1&line=12",
      expected: "/projects/project-1/file?path=%2Ftmp%2Freport.md&line=12",
    },
    {
      basePath: "/-/relay/studio",
      kind: "local-file",
      href: "/api/local-file?path=%2Ftmp%2Freport.md&render=1&line=12",
      expected:
        "/-/relay/studio/projects/project-1/file?path=%2Ftmp%2Freport.md&line=12",
    },
  ])(
    "opens $kind reports separately on '$basePath' without replacing the chat",
    ({ basePath, kind, href, expected }) => {
      const entry = detailMocks.data?.entries.find(
        (entry) => entry.kind === "assistant",
      );
      if (entry?.kind !== "assistant" || !entry.text[0])
        throw new Error("Missing answer");
      entry.text[0].augmentHtml = `<p><a data-ya-resource="${kind}" href="${href}">Full report</a></p>`;
      renderDetail(basePath);
      const link = screen.getByRole("link", { name: "Full report" });
      expect(link.getAttribute("target")).toBe("_blank");
      expect(link.getAttribute("rel")).toContain("noopener");
      expect(link.getAttribute("href")).toBe(expected);
      expect(screen.getByRole("textbox").hasAttribute("placeholder")).toBe(
        false,
      );
    },
  );

  it("keeps provider errors and retry warnings visible after a later answer", () => {
    const renderItems = buildSessionDetailRenderItems({
      messages: [
        { id: "prompt", type: "user", content: "Check the release." },
        {
          id: "retry",
          type: "error",
          error: "Connection lost. Retrying.",
          codexWillRetry: true,
        },
        {
          id: "failure",
          type: "error",
          error: "Account quota exhausted <script>unsafe</script>",
        },
        {
          id: "answer",
          type: "assistant",
          content: [
            { type: "text", text: "The earlier partial result is ready." },
          ],
        },
      ],
      provider: "codex",
    });
    detailMocks.data = detailData({
      entries: createCockpitTranscriptEntries({
        sourceKey: "local",
        sessionId: "session-1",
        renderItems,
      }),
    });
    const view = renderDetail();
    expect(screen.getByText("Connection lost. Retrying.")).toBeTruthy();
    expect(
      screen.getByText("Account quota exhausted <script>unsafe</script>"),
    ).toBeTruthy();
    expect(
      screen.getByText("The earlier partial result is ready."),
    ).toBeTruthy();
    expect(view.container.querySelector("script")).toBeNull();
  });

  it("renders a quiet read-only conversation with the shared read-aloud entry", () => {
    renderDetail();

    expect(
      screen.getByRole("heading", { name: "Release summary", level: 2 }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Release summary", level: 3 }),
    ).toBeTruthy();
    expect(screen.getByText("Prepare the release summary.")).toBeTruthy();
    expect(screen.getByText("Sonnet 4.5")).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Read response aloud" }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy response" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Copy prompt" })).toBeTruthy();
    expect(
      screen.queryByRole("link", { name: "Open in existing view" }),
    ).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "More actions" }));
    expect(
      screen
        .getByRole("menuitem", { name: "Open in existing view" })
        .getAttribute("href"),
    ).toBe("/projects/project-1/sessions/session-1");
  });

  it.each([false, true])(
    "shows the session actions once in the header (phone: %s)",
    (phone) => {
      const { container } = render(
        <CockpitDrawerOpenerProvider value={phone ? vi.fn() : null}>
          {detailTree("/-/relay/studio")}
        </CockpitDrawerOpenerProvider>,
      );
      const header = container.querySelector("article > header");
      if (!header) throw new Error("Missing session header");
      const actions = within(header as HTMLElement);
      expect(
        actions.getAllByRole("button", { name: /^Session info/ }),
      ).toHaveLength(1);
      expect(
        actions.getAllByRole("button", { name: "More actions" }),
      ).toHaveLength(1);
      const newSession = actions.getAllByRole("link", { name: "New Session" });
      expect(newSession).toHaveLength(1);
      expect(newSession[0]?.getAttribute("href")).toBe(
        "/-/relay/studio/cockpit?view=new&project=project-1",
      );
    },
  );

  it.each([
    {
      usage: { percentage: 16, inputTokens: 32_000, contextWindow: 200_000 },
      badge: "16%",
      context: "16% · 32K of 200K tokens",
    },
    {
      usage: { percentage: 0, inputTokens: 0, contextWindow: 100_000 },
      badge: "0%",
      context: "0% · 0 of 100K tokens",
    },
    {
      usage: { percentage: 120, inputTokens: 120_000, contextWindow: 100_000 },
      badge: "120K",
      context: "Context: 120,000 tokens (window size unknown)",
    },
    { usage: undefined, badge: "—", context: "Context usage unavailable" },
  ])(
    "opens read-only session info from the $badge context trigger",
    ({ usage, badge, context }) => {
      const data = detailData();
      if (!data.session) throw new Error("Missing session fixture");
      detailMocks.data = {
        ...data,
        session: {
          ...data.session,
          contextUsage: usage,
          effectiveModelSettings: {
            requestedModel: "sonnet",
            thinking: { type: "adaptive" },
            effort: "high",
          },
        },
      };
      renderDetail();
      const trigger = screen.getByRole("button", { name: /^Session info/ });
      expect(trigger.textContent).toBe(badge);
      fireEvent.click(trigger);
      const dialog = within(screen.getByRole("dialog", { name: "Session" }));
      expect(dialog.getByText("Sonnet 4.5")).toBeTruthy();
      expect(dialog.getByText("High")).toBeTruthy();
      expect(dialog.getByText(context)).toBeTruthy();
      expect(dialog.getByText("/work/projects/atlas").title).toBe(
        "/work/projects/atlas",
      );
      expect(dialog.queryByRole("radio")).toBeNull();
      expect(dialog.queryByRole("combobox")).toBeNull();
      expect(
        dialog.queryByRole("button", { name: /apply|sonnet|high/i }),
      ).toBeNull();
    },
  );

  it("shows a live process's actual effort when the loaded session still has an older value", async () => {
    const data = detailData();
    if (!data.session) throw new Error("Missing session fixture");
    const status = { owner: "self", processId: "process-1" } as const;
    detailMocks.data = {
      ...data,
      status,
      composer: { ...data.composer, status },
      session: {
        ...data.session,
        effectiveModelSettings: {
          requestedModel: "sonnet",
          thinking: { type: "adaptive" },
          effort: "high",
        },
      },
    };
    detailMocks.transport.fetch.mockResolvedValueOnce({
      ownership: status,
      session: {
        effectiveLaunchSettings: {
          schemaVersion: 1,
          revision: 2,
          permissionMode: "default",
          requestedModel: "sonnet",
          serviceTier: null,
          thinking: { type: "adaptive", display: "summarized" },
          effort: "max",
        },
      },
    });
    renderDetail();
    fireEvent.click(screen.getByRole("button", { name: /^Session info/ }));
    const dialog = within(screen.getByRole("dialog", { name: "Session" }));
    expect(await dialog.findByText("Max")).toBeTruthy();
    expect(detailMocks.transport.fetch).toHaveBeenCalledWith(
      "/projects/project-1/sessions/session-1/metadata",
      undefined,
    );
  });

  it("renames through the session metadata action on Enter and blur, and discards on Escape", async () => {
    const rename = vi.fn(async () => true);
    const data = detailData();
    detailMocks.data = {
      ...data,
      composer: { ...data.composer, actualSessionId: "canonical-1" },
    };
    render(detailTree("", rename));
    fireEvent.click(screen.getByRole("button", { name: /^Session info/ }));
    const dialog = within(screen.getByRole("dialog", { name: "Session" }));
    const edit = (value: string) => {
      fireEvent.click(dialog.getByRole("button", { name: /^Rename/ }));
      const input = dialog.getByRole("textbox", { name: "Session name" });
      fireEvent.change(input, { target: { value } });
      return input;
    };
    const discarded = edit("Discard this");
    act(() => {
      fireEvent.keyDown(discarded, { key: "Escape" });
      fireEvent.blur(discarded);
    });
    expect(dialog.queryByRole("textbox")).toBeNull();
    expect(rename).not.toHaveBeenCalled();

    const accepted = edit("  New name  ");
    await act(async () => {
      fireEvent.keyDown(accepted, { key: "Enter" });
      await rename.mock.results[0]?.value;
      await Promise.resolve();
      fireEvent.blur(accepted);
    });
    expect(dialog.queryByRole("textbox")).toBeNull();
    expect(rename).toHaveBeenCalledExactlyOnceWith("canonical-1", "New name");
    expect(detailMocks.data?.setSessionTitle).toHaveBeenCalledWith("New name");

    fireEvent.blur(edit("Another name"));
    await waitFor(() => expect(dialog.queryByRole("textbox")).toBeNull());
    expect(rename).toHaveBeenNthCalledWith(2, "canonical-1", "Another name");
    expect(rename).toHaveBeenCalledTimes(2);
  });

  it("keeps a failed rename visible when clicking outside the panel", async () => {
    const rename = vi.fn(async () => false);
    render(detailTree("", rename));
    fireEvent.click(screen.getByRole("button", { name: /^Session info/ }));
    const dialog = within(screen.getByRole("dialog", { name: "Session" }));
    fireEvent.click(dialog.getByRole("button", { name: /^Rename/ }));
    const input = dialog.getByRole<HTMLInputElement>("textbox", {
      name: "Session name",
    });
    fireEvent.change(input, { target: { value: "Keep this title" } });
    fireEvent.mouseDown(
      screen.getByRole("heading", { name: "Release summary", level: 2 }),
    );
    expect((await dialog.findByRole("alert")).textContent).toBe(
      "The session could not be renamed.",
    );
    expect(input.value).toBe("Keep this title");
    expect(rename).toHaveBeenCalledTimes(1);
  });

  it("keeps opened live thinking open when the answer starts streaming", () => {
    const thinkingOnly = {
      kind: "assistant" as const,
      key: "live-assistant",
      text: [],
      thinking: [
        {
          id: "live-thinking",
          text: "Comparing the two drafts.",
          status: "complete" as const,
        },
      ],
      spokenText: "",
      isStreaming: false,
    };
    detailMocks.data = detailData({
      entries: [thinkingOnly],
      processState: "in-turn",
    });
    const view = renderDetail();
    const live = screen.getByRole("button", { name: /^Working/ });
    expect(live.textContent).not.toMatch(/steps?/);
    expect(view.container.querySelector("details")).toBeNull();
    fireEvent.click(live);
    const thinking = view.container.querySelector("details");
    if (!thinking) throw new Error("thinking missing");
    thinking.open = true;

    detailMocks.data = detailData({
      entries: [
        {
          ...thinkingOnly,
          text: [
            {
              id: "live-text",
              text: "The second draft",
              isStreaming: true,
              abortedMidStream: false,
            },
          ],
          isStreaming: true,
        },
      ],
      processState: "in-turn",
    });
    view.rerender(detailTree());

    expect(screen.getByText("The second draft")).toBeTruthy();
    expect(view.container.querySelector("details")).toBe(thinking);
    expect(thinking.open).toBe(true);
  });

  it("says when a new session failed to start instead of an empty conversation", () => {
    const base = detailData();
    detailMocks.data = detailData({
      entries: [],
      session: base.session && {
        ...base.session,
        initialPrompt: "Look at this",
        creation: {
          state: "failed",
          attemptId: "a1",
          updatedAt: "2026-11-09T12:00:00.000Z",
          delivery: "not-admitted",
          failure: "startup-unavailable",
        },
      },
    });
    renderDetail();

    expect(
      screen.getByText("The session could not start. Your prompt is saved."),
    ).toBeTruthy();
    expect(screen.queryByText("No conversation yet")).toBeNull();
  });

  it("shows work in another program in the header and beside the composer", () => {
    detailMocks.data = detailData({
      status: { owner: "external" },
      workingElsewhere: true,
    });
    renderDetail();

    expect(
      screen.getByRole("img", { name: "Working in another program" }),
    ).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain(
      "Working elsewhere",
    );
  });

  it("keeps queued prompts in the transcript and shows the working status outside it", () => {
    detailMocks.data = detailData({
      processState: "in-turn",
      outgoing: [
        {
          key: "local-outgoing-1",
          status: "queued",
          position: 1,
          text: "Then update the changelog.",
          timestamp: "2026-09-24T09:00:02.000Z",
          attachments: [],
        },
        {
          key: "local-outgoing-2",
          status: "queued",
          position: 2,
          text: "And tag the release.",
          attachments: [{ name: "notes.txt", size: "2.0 KB" }],
        },
        {
          key: "local-outgoing-3",
          status: "command",
          loop: { completed: 1, total: 3 },
          text: "Repeat this task.",
          attachments: [],
          attachmentCount: 2,
        },
      ],
    });
    const { container } = renderDetail();

    const rows = [
      ...container.querySelectorAll<HTMLElement>(
        '[data-entry-kind="outgoing"]',
      ),
    ];
    expect(rows.map((row) => row.dataset.outgoingStatus)).toEqual([
      "queued",
      "queued",
      "command",
    ]);
    expect(rows[2]?.textContent).toContain("Repeating, 1 of 3 done");
    expect(rows[2]?.textContent).toContain("Attachments: 2");
    expect(rows[0]?.textContent).toContain("Then update the changelog.");
    expect(rows[0]?.textContent).toContain("Queued, next");
    expect(rows[1]?.textContent).toContain("Queued, #2");
    expect(rows[1]?.textContent).toContain("notes.txt");
    const working = screen.getByRole("status");
    expect(working.textContent).toContain("Preparing a response");
    const transcript = screen.getByRole("region", {
      name: "Session conversation",
    });
    expect(transcript.contains(working)).toBe(false);
    expect(rows.every((row) => transcript.contains(row))).toBe(true);
  });

  it("identifies the running tool in the current turn", () => {
    detailMocks.data = detailData({
      processState: "in-turn",
      entries: [
        ...detailData().entries,
        {
          kind: "tool",
          key: "running",
          tool: createCockpitToolDisplay({
            type: "tool_call",
            id: "running",
            toolName: "Bash",
            toolInput: { command: "pnpm typecheck" },
            sourceMessages: [],
            status: "pending",
          }),
        },
      ],
    });
    renderDetail();
    const status = screen.getByRole("status");
    expect(within(status).getByText("Bash · pnpm typecheck")).toBeTruthy();
  });

  it.each([
    {
      title: "Check the header User uploaded files: - [private.png](...",
      customTitle: undefined,
    },
    {
      title: "Check the header\n\nUser uploaded files:\n- [private.png](...",
      customTitle: undefined,
    },
    {
      title: "Check the header User uploaded files: - [private.png](...",
      customTitle: "Header review",
    },
  ])(
    "removes the upload footer from inferred titles ($customTitle)",
    ({ title, customTitle }) => {
      const data = detailData();
      if (!data.session) throw new Error("Missing session fixture");
      detailMocks.data = {
        ...data,
        session: { ...data.session, title, customTitle },
      };
      renderDetail();
      expect(
        screen.getByRole("heading", {
          name: customTitle ?? "Check the header",
        }),
      ).toBeTruthy();
    },
  );

  it("keeps a following reader at the end when the transcript resizes", () => {
    const callbacks: Array<() => void> = [];
    vi.stubGlobal(
      "ResizeObserver",
      class {
        constructor(callback: () => void) {
          callbacks.push(callback);
        }
        observe() {}
        disconnect() {}
      },
    );
    try {
      renderDetail();
      const transcript = screen.getByLabelText("Session conversation");
      Object.defineProperty(transcript, "scrollHeight", {
        configurable: true,
        get: () => 900,
      });
      for (const callback of callbacks) callback();
      expect(transcript.scrollTop).toBe(900);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("lets a reader leave the end in small steps while updates stream", () => {
    detailMocks.data = detailData({ processState: "in-turn" });
    const view = renderDetail();
    const transcript = screen.getByLabelText("Session conversation");
    let height = 2000;
    Object.defineProperty(transcript, "scrollHeight", {
      configurable: true,
      get: () => height,
    });
    Object.defineProperty(transcript, "clientHeight", {
      configurable: true,
      get: () => 400,
    });
    transcript.scrollTop = 1600;
    fireEvent.scroll(transcript);

    // One wheel or touch frame moves less than the near-end band.
    transcript.scrollTop = 1590;
    fireEvent.scroll(transcript);
    height = 2100;
    const entries = detailMocks.data?.entries ?? [];
    detailMocks.data = detailData({
      entries: [
        ...entries,
        { kind: "user", key: "live-tail", text: "A live update arrived." },
      ],
      processState: "in-turn",
    });
    view.rerender(detailTree());

    expect(transcript.scrollTop).toBe(1590);
    expect(screen.getByRole("button", { name: "Jump to latest" })).toBeTruthy();

    // Returning to the end follows again.
    transcript.scrollTop = 1700;
    fireEvent.scroll(transcript);
    expect(screen.queryByRole("button", { name: "Jump to latest" })).toBeNull();
  });

  it("keeps an idle session to a grey dot without a finished label", () => {
    renderDetail();

    expect(screen.getByRole("img", { name: "Idle" })).toBeTruthy();
    expect(screen.queryByText("Finished")).toBeNull();
    expect(screen.queryByText("Idle")).toBeNull();
  });

  it("loads older history through the canonical session action", () => {
    renderDetail();
    fireEvent.click(
      screen.getByRole("button", { name: "Load older messages" }),
    );
    expect(detailMocks.data?.loadOlderMessages).toHaveBeenCalledTimes(1);
  });

  it("anchors only a real history prepend when a live row arrives during loading", async () => {
    let finishLoading = () => {};
    const loadOlderMessages = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finishLoading = resolve;
        }),
    );
    const initial = detailData({ loadOlderMessages });
    detailMocks.data = initial;
    const view = renderDetail();
    const transcript = screen.getByLabelText("Session conversation");
    Object.defineProperty(transcript, "scrollHeight", {
      configurable: true,
      get: () => (detailMocks.data?.entries.length ?? 0) * 100,
    });
    const anchor = transcript.querySelector<HTMLElement>(
      '[data-cockpit-entry-key="local-user-1"]',
    );
    if (!anchor) throw new Error("missing transcript anchor fixture");
    anchor.getBoundingClientRect = () => {
      const anchorIndex =
        detailMocks.data?.entries.findIndex(
          (entry) => entry.key === "local-user-1",
        ) ?? 0;
      return {
        bottom: (anchorIndex + 1) * 100,
        height: 100,
        left: 0,
        right: 100,
        top: anchorIndex * 100,
        width: 100,
        x: 0,
        y: anchorIndex * 100,
        toJSON: () => ({}),
      };
    };
    transcript.scrollTop = 40;

    fireEvent.click(
      screen.getByRole("button", { name: "Load older messages" }),
    );

    const liveTail = {
      kind: "user" as const,
      key: "live-tail",
      text: "A live update arrived.",
      timestamp: "2026-09-24T09:00:02.000Z",
    };
    detailMocks.data = {
      ...initial,
      entries: [...initial.entries, liveTail],
    };
    view.rerender(detailTree());
    expect(transcript.scrollTop).toBe(40);

    const older = {
      kind: "user" as const,
      key: "older-user",
      text: "An older message.",
      timestamp: "2026-09-24T08:59:00.000Z",
    };
    detailMocks.data = {
      ...initial,
      entries: [older, ...initial.entries, liveTail],
    };
    view.rerender(detailTree());
    expect(transcript.scrollTop).toBe(140);

    await act(async () => {
      finishLoading();
      await Promise.resolve();
    });
  });

  it("keeps retained content visible while reconnecting", () => {
    detailMocks.data = detailData({
      processState: "in-turn",
      sessionUpdatesConnected: false,
      sessionUpdatesResubscribing: true,
      status: { owner: "self", processId: "process-1" },
    });
    renderDetail();

    expect(screen.getByRole("img", { name: "Reconnecting" })).toBeTruthy();
    expect(screen.getByText("Everything is ready.")).toBeTruthy();
  });

  it("clears local approval answers when the source identity changes", () => {
    const request = {
      id: "shared-request",
      sessionId: "session-1",
      type: "question" as const,
      prompt: "Add a fictional review note.",
      toolName: "AskUserQuestion",
      toolInput: {
        questions: [
          {
            id: "note",
            header: "Review note",
            question: "What should the note say?",
            isOther: true,
            options: [],
          },
        ],
      },
      timestamp: "2026-09-24T09:00:03.000Z",
    };
    detailMocks.data = detailData({
      attention: {
        interruptible: true,
        request,
        respond: vi.fn(async () => ({ kind: "accepted" as const })),
        stop: vi.fn(async () => ({ kind: "accepted" as const })),
      },
      processState: "waiting-input",
      status: { owner: "self", processId: "shared-process" },
    });
    const view = renderDetail();
    const answer = screen.getByRole("textbox", {
      name: "Review note: Write another answer",
    });
    fireEvent.change(answer, { target: { value: "Old source answer" } });
    expect((answer as HTMLInputElement).value).toBe("Old source answer");

    detailMocks.sourceKey = "relay:studio";
    view.rerender(detailTree());

    expect(
      (
        screen.getByRole("textbox", {
          name: "Review note: Write another answer",
        }) as HTMLInputElement
      ).value,
    ).toBe("");
  });

  it("clears local stop feedback when the session context changes", async () => {
    const stop = vi.fn(async () => ({ kind: "accepted" as const }));
    detailMocks.data = detailData({
      attention: {
        interruptible: true,
        request: null,
        respond: vi.fn(async () => ({ kind: "accepted" as const })),
        stop,
      },
      processState: "in-turn",
      status: { owner: "self", processId: "shared-process" },
      composer: {
        ...detailData().composer,
        processState: "in-turn",
        status: { owner: "self", processId: "shared-process" },
      },
    });
    const view = renderDetail();
    const composer = screen.getByRole("region", {
      name: "Send a message to resume...",
    });
    const stopButton = screen.getByRole("button", {
      name: "Stop current turn",
    });
    expect(composer.contains(stopButton)).toBe(false);
    const arrow = within(composer).getByRole("button", {
      name: "Queue message",
    });
    expect((arrow as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(within(composer).getByRole("textbox"), {
      target: { value: "Please add one detail." },
    });
    expect((arrow as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(stopButton);
    expect(await screen.findByText("Stop requested")).toBeTruthy();

    detailMocks.sourceKey = "relay:studio";
    view.rerender(detailTree());

    expect(screen.queryByText("Stop requested")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Stop current turn" }),
    ).toBeTruthy();
  });

  it("keeps a pending approval visible while session updates reconnect", () => {
    detailMocks.data = detailData({
      attention: {
        interruptible: true,
        request: {
          id: "approval-1",
          sessionId: "session-1",
          type: "tool-approval",
          prompt: "Allow the invented formatting command?",
          toolName: "Bash",
          toolInput: { command: "printf demo" },
          timestamp: "2026-09-24T09:00:02.000Z",
        },
        respond: vi.fn(async () => ({ kind: "accepted" as const })),
        stop: vi.fn(async () => ({ kind: "accepted" as const })),
      },
      processState: "waiting-input",
      sessionUpdatesConnected: false,
      sessionUpdatesResubscribing: true,
      status: { owner: "self", processId: "process-1" },
    });
    renderDetail();

    expect(
      screen.getByRole("heading", { name: "Review this action" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Stop current turn" }),
    ).toBeTruthy();
  });

  it("offers one server-authoritative stop request during rapid clicks", () => {
    const stop = vi.fn(
      () =>
        new Promise<{ kind: "accepted" }>(() => {
          // Keep the first request pending while the second click is attempted.
        }),
    );
    detailMocks.data = detailData({
      attention: {
        interruptible: true,
        request: null,
        respond: vi.fn(async () => ({ kind: "accepted" as const })),
        stop,
      },
      processState: "in-turn",
      status: { owner: "self", processId: "process-1" },
    });
    renderDetail();

    const stopButton = screen.getByRole("button", {
      name: "Stop current turn",
    });
    fireEvent.click(stopButton);
    fireEvent.click(stopButton);

    expect(stop).toHaveBeenCalledTimes(1);
    expect(stopButton.getAttribute("data-cockpit-shortcut")).toBe("stop");
    expect(stopButton.getAttribute("aria-keyshortcuts")).toBe("Escape");
  });

  it("keeps Stop and the pending action card reachable through parent updates", () => {
    const initial = detailData({
      attention: {
        interruptible: true,
        request: {
          id: "request-1",
          sessionId: "session-1",
          type: "tool-approval",
          prompt: "Allow the fictional tool?",
          toolName: "UnfamiliarTool",
          toolInput: { task: "Check the fictional preview." },
          timestamp: "2026-09-25T01:00:00.000Z",
        },
        respond: vi.fn(async () => ({ kind: "accepted" as const })),
        stop: vi.fn(async () => ({ kind: "accepted" as const })),
      },
      processState: "waiting-input",
      status: { owner: "self", processId: "process-1" },
    });
    detailMocks.data = initial;
    const view = renderDetail();

    for (let update = 0; update < 5; update += 1) {
      detailMocks.data = {
        ...initial,
        entries: [...initial.entries],
      };
      view.rerender(detailTree());
    }

    expect(
      screen.getByRole("button", { name: "Stop current turn" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("heading", { name: "Review this action" }),
    ).toBeTruthy();
  });

  it("defers storming transcript tails while the direct stop action stays immediate", async () => {
    const stop = vi.fn(async () => ({ kind: "accepted" as const }));
    const initial = detailData({
      attention: {
        interruptible: true,
        request: null,
        respond: vi.fn(async () => ({ kind: "accepted" as const })),
        stop,
      },
      processState: "in-turn",
      sessionUpdatesConnected: true,
      status: { owner: "self", processId: "storm-process" },
    });
    detailMocks.data = initial;
    const host = document.createElement("div");
    document.body.append(host);
    const root = createRoot(host);
    act(() => root.render(detailTree()));
    const stopButton = screen.getByRole("button", {
      name: "Stop current turn",
    });
    stopButton.focus();

    const storm: CockpitSessionDetailData = {
      ...initial,
      entries: [
        ...initial.entries,
        {
          kind: "user",
          key: "storm-tail",
          text: "Invented storm update",
        },
      ],
    };
    detailMocks.data = storm;
    act(() => {
      flushSync(() => root.render(detailTree()));
      expect(screen.queryByText("Invented storm update")).toBeNull();
      expect(screen.getByRole("button", { name: "Stop current turn" })).toBe(
        stopButton,
      );
      expect(document.activeElement).toBe(stopButton);
      fireEvent.click(stopButton);
    });

    await screen.findByText("Stop requested");
    expect(stop).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Invented storm update")).toBeTruthy();

    detailMocks.data = {
      ...storm,
      entries: [
        {
          kind: "user",
          key: "older-prefix",
          text: "Invented older update",
        },
        ...storm.entries,
      ],
    };
    act(() => {
      flushSync(() => root.render(detailTree()));
      expect(screen.getByText("Invented older update")).toBeTruthy();
    });

    act(() => root.unmount());
    host.remove();
  });

  describe("finished turns", () => {
    const workedTurn = createCockpitTranscriptEntries({
      sourceKey: "local",
      sessionId: "session-1",
      renderItems: [
        {
          type: "user_prompt",
          id: "user-1",
          content: "Check the release notes.",
          sourceMessages: [{ uuid: "user-1" }],
        },
        {
          type: "text",
          id: "note-1",
          text: "Looking at the notes first.",
          sourceBlockIndex: 0,
          sourceMessages: [{ uuid: "assistant-1" }],
        },
        {
          type: "tool_call",
          id: "tool-1",
          toolName: "Bash",
          toolInput: { command: "cat NOTES.md" },
          toolResult: { content: "ok", isError: false },
          status: "complete",
          sourceMessages: [{ uuid: "assistant-1" }],
        },
        {
          type: "text",
          id: "answer-1",
          text: "The release notes are complete.",
          sourceBlockIndex: 0,
          sourceMessages: [{ uuid: "assistant-2" }],
        },
      ],
    });

    it("shows only the prompt and the final answer until the reader opens the work", () => {
      detailMocks.data = detailData({ entries: workedTurn });
      renderDetail();

      expect(screen.getByText("Check the release notes.")).toBeTruthy();
      expect(screen.getByText("The release notes are complete.")).toBeTruthy();
      expect(screen.queryByText("Looking at the notes first.")).toBeNull();
      const fold = screen.getByRole("button", {
        name: "1 step · 1 interim message",
      });
      expect(fold.getAttribute("aria-expanded")).toBe("false");

      fireEvent.click(fold);

      expect(fold.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByText("Looking at the notes first.")).toBeTruthy();
      expect(screen.getByText("The release notes are complete.")).toBeTruthy();
    });

    it("opens and recloses the running turn without hiding the final text", () => {
      detailMocks.data = detailData({
        entries: workedTurn,
        processState: "in-turn",
      });
      const view = renderDetail();

      const block = screen.getByRole("button", { name: /Working · 1 step/ });
      expect(block.getAttribute("aria-expanded")).toBe("false");
      expect(screen.getByText(/Looking at the notes first/)).toBeTruthy();
      expect(screen.getByText("The release notes are complete.")).toBeTruthy();
      expect(
        view.container.querySelector("details[data-tool-kind]"),
      ).toBeNull();

      fireEvent.click(block);
      expect(block.getAttribute("aria-expanded")).toBe("true");
      expect(screen.getByText("Looking at the notes first.")).toBeTruthy();
      fireEvent.click(block);
      expect(block.getAttribute("aria-expanded")).toBe("false");
      expect(
        view.container.querySelector("details[data-tool-kind]"),
      ).toBeNull();
      expect(
        screen.getByText("Looking at the notes first.", { selector: "q" }),
      ).toBeTruthy();
    });

    it("folds a turn that ends while the reader follows the end", () => {
      detailMocks.data = detailData({
        entries: workedTurn,
        processState: "in-turn",
      });
      const view = renderDetail();
      expect(screen.getByText(/Looking at the notes first/)).toBeTruthy();

      detailMocks.data = detailData({ entries: workedTurn });
      view.rerender(detailTree());

      expect(screen.queryByText(/Looking at the notes first/)).toBeNull();
    });

    it("keeps an idle approval's tool and action visible below the fold", async () => {
      const entries = createCockpitTranscriptEntries({
        sourceKey: "local",
        sessionId: "session-1",
        renderItems: [
          {
            type: "user_prompt",
            id: "prompt",
            content: "Check two commands.",
            sourceMessages: [],
          },
          {
            type: "tool_call",
            id: "first",
            toolName: "Bash",
            toolInput: { command: "pwd" },
            status: "complete",
            sourceMessages: [],
          },
          {
            type: "tool_call",
            id: "waiting",
            toolName: "Bash",
            toolInput: { command: "ls" },
            status: "incomplete",
            sourceMessages: [],
          },
          {
            type: "tool_call",
            id: "later",
            toolName: "Read",
            toolInput: { file_path: "/tmp/example" },
            status: "complete",
            sourceMessages: [],
          },
        ],
      });
      const data = detailData({ entries, processState: "idle" });
      detailMocks.data = {
        ...data,
        attention: {
          ...data.attention,
          request: {
            id: "approval-id",
            sessionId: "session-1",
            type: "tool-approval",
            prompt: "Allow Bash?",
            toolName: "Bash",
            toolInput: { command: "ls" },
            timestamp: "2026-09-25T01:00:00.000Z",
          },
        },
      };
      const view = renderDetail();
      expect(screen.queryByText("pwd")).toBeNull();
      const awaiting = view.container.querySelector(
        "details[data-status='pending']",
      );
      expect(awaiting?.textContent).toContain("ls");
      expect(awaiting?.textContent).toContain("Waiting for you");
      const approve = screen.getByRole("button", { name: "Approve" });
      expect(approve.hasAttribute("disabled")).toBe(false);
      await act(async () => fireEvent.click(approve));
      expect(data.attention.respond).toHaveBeenCalledWith(
        "approval-id",
        "approve",
        undefined,
      );
    });

    it("resumes following when closing a fold leaves the reader at the end", async () => {
      detailMocks.data = detailData({ entries: workedTurn });
      renderDetail();
      const transcript = screen.getByLabelText("Session conversation");
      Object.defineProperty(transcript, "scrollHeight", {
        configurable: true,
        get: () => 500,
      });
      Object.defineProperty(transcript, "clientHeight", {
        configurable: true,
        get: () => 480,
      });
      const fold = screen.getByRole("button", {
        name: "1 step · 1 interim message",
      });

      fireEvent.click(fold);
      fireEvent.click(fold);
      await act(
        () =>
          new Promise((resolve) => requestAnimationFrame(() => resolve(null))),
      );

      expect(
        screen.queryByRole("button", { name: "Jump to latest" }),
      ).toBeNull();
    });

    it("holds a turn open that ends while the reader is scrolled up in it", () => {
      detailMocks.data = detailData({
        entries: workedTurn,
        processState: "in-turn",
      });
      const view = renderDetail();
      const transcript = screen.getByLabelText("Session conversation");
      Object.defineProperty(transcript, "scrollHeight", {
        configurable: true,
        get: () => 2000,
      });
      Object.defineProperty(transcript, "clientHeight", {
        configurable: true,
        get: () => 400,
      });
      transcript.scrollTop = 100;
      fireEvent.scroll(transcript);
      const live = screen.getByRole("button", { name: /Working · 1 step/ });
      fireEvent.click(live);

      const tool = view.container.querySelector<HTMLDetailsElement>(
        "details[data-status]",
      );
      if (!tool) throw new Error("tool missing");
      tool.open = true;
      fireEvent(tool, new Event("toggle"));

      detailMocks.data = detailData({ entries: workedTurn });
      view.rerender(detailTree());
      expect(screen.getByText("Looking at the notes first.")).toBeTruthy();
      expect(view.container.querySelector("details[open]")).toBe(tool);
      expect(screen.getByRole("button", { name: /Ended · 1 step/ })).toBe(live);

      transcript.scrollTop = 1600;
      fireEvent.scroll(transcript);
      expect(screen.queryByText("Looking at the notes first.")).toBeNull();
    });
  });
});
