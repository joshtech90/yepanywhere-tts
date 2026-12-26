import {
  DEFAULT_AUTO_SESSION_TITLE_SETTINGS,
  type AutoSessionTitleSettings,
  type UrlProjectId,
} from "@yep-anywhere/shared";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  AUTO_SESSION_TITLE_MAX_AGE_MS,
  AUTO_SESSION_TITLE_HELPER_PROVIDER,
  AutoSessionTitleService,
  type AutoSessionTitleServiceOptions,
  buildTranscriptExcerpt,
  type AutoTitleSessionContext,
} from "../../src/services/AutoSessionTitleService.js";
import { EventBus } from "../../src/watcher/EventBus.js";

const PROJECT_ID = "cHJvag" as UrlProjectId;
const NOW = Date.parse("2026-08-01T12:00:00.000Z");

function fixture(
  overrides: {
    settings?: Partial<AutoSessionTitleSettings>;
    context?: Partial<AutoTitleSessionContext> | null;
    generate?: (text: string) => Promise<{ text: string }>;
    customTitle?: string;
  } = {},
) {
  const eventBus = new EventBus();
  const titles = new Map<string, string>();
  const settings: AutoSessionTitleSettings = {
    ...DEFAULT_AUTO_SESSION_TITLE_SETTINGS,
    enabled: true,
    delaySeconds: 0,
    triggerMessageCount: 2,
    ...overrides.settings,
  };
  const context: AutoTitleSessionContext | null =
    overrides.context === null
      ? null
      : {
          provider: "claude",
          fullTitle: "Kannst du bitte bei Stripe die Gebuehren anfragen?",
          lastAgentText: "Ich schreibe den Support an.",
          messageCount: 2,
          ...overrides.context,
        };

  const generateTitle = vi.fn<AutoSessionTitleServiceOptions["generateTitle"]>(
    async (): Promise<{ text: string }> => ({ text: "Stripe anfragen" }),
  );
  const loadContext = vi.fn(async () => context);
  const setTitle = vi.fn(async (sessionId: string, title: string) => {
    titles.set(sessionId, title);
  });

  const service = new AutoSessionTitleService({
    eventBus,
    getSettings: () => settings,
    getCustomTitle: (sessionId) =>
      titles.get(sessionId) ?? overrides.customTitle,
    setTitle,
    loadContext,
    generateTitle,
    now: () => NOW,
    // Run the debounce immediately so tests do not depend on wall time.
    setTimeoutFn: ((fn: () => void) => {
      queueMicrotask(fn);
      return 0 as unknown as ReturnType<typeof setTimeout>;
    }) as unknown as typeof setTimeout,
    clearTimeoutFn: (() => {}) as unknown as typeof clearTimeout,
  });

  return {
    service,
    eventBus,
    titles,
    settings,
    generateTitle,
    loadContext,
    setTitle,
  };
}

/** Let the microtask-based debounce and the async job chain settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 12; i += 1) {
    await Promise.resolve();
  }
}

function emitUpdate(
  eventBus: EventBus,
  sessionId: string,
  updatedAt = new Date(NOW).toISOString(),
): void {
  eventBus.emit({
    type: "session-updated",
    sessionId,
    projectId: PROJECT_ID,
    updatedAt,
    timestamp: new Date(NOW).toISOString(),
  });
}

describe("AutoSessionTitleService", () => {
  let harness: ReturnType<typeof fixture>;

  beforeEach(() => {
    harness = fixture();
    harness.service.start();
  });

  it("titles a fresh session and emits the metadata change", async () => {
    const seen: string[] = [];
    harness.eventBus.subscribe((event) => {
      if (event.type === "session-metadata-changed" && event.title) {
        seen.push(event.title);
      }
    });

    emitUpdate(harness.eventBus, "s1");
    await settle();

    expect(harness.titles.get("s1")).toBe("Stripe anfragen");
    expect(seen).toEqual(["Stripe anfragen"]);
    expect(harness.service.getOutcome("s1")).toBe("done");
  });

  it("uses Claude Haiku to title a Codex session", async () => {
    const codex = fixture({ context: { provider: "codex" } });
    codex.service.start();
    emitUpdate(codex.eventBus, "codex-session");
    await settle();

    expect(codex.generateTitle).toHaveBeenCalledWith(
      AUTO_SESSION_TITLE_HELPER_PROVIDER,
      expect.objectContaining({ model: "cheapest" }),
    );
    expect(AUTO_SESSION_TITLE_HELPER_PROVIDER).toBe("claude");
  });

  it("titles each session only once even under a burst of updates", async () => {
    for (let i = 0; i < 5; i += 1) emitUpdate(harness.eventBus, "s1");
    await settle();
    emitUpdate(harness.eventBus, "s1");
    await settle();

    expect(harness.generateTitle).toHaveBeenCalledTimes(1);
    expect(harness.setTitle).toHaveBeenCalledTimes(1);
  });

  it("does nothing while disabled", async () => {
    const off = fixture({ settings: { enabled: false } });
    off.service.start();
    emitUpdate(off.eventBus, "s1");
    await settle();

    expect(off.generateTitle).not.toHaveBeenCalled();
    expect(off.loadContext).not.toHaveBeenCalled();
  });

  it("never overwrites a title the user already set", async () => {
    const named = fixture({ customTitle: "Von Hand benannt" });
    named.service.start();
    emitUpdate(named.eventBus, "s1");
    await settle();

    expect(named.generateTitle).not.toHaveBeenCalled();
    expect(named.service.getOutcome("s1")).toBe("skipped");
  });

  it("stops generating once the user renames mid-flight", async () => {
    harness.eventBus.emit({
      type: "session-metadata-changed",
      sessionId: "s1",
      title: "Von Hand benannt",
      timestamp: new Date(NOW).toISOString(),
    });
    emitUpdate(harness.eventBus, "s1");
    await settle();

    expect(harness.generateTitle).not.toHaveBeenCalled();
    expect(harness.service.getOutcome("s1")).toBe("skipped");
  });

  it("skips sessions older than the freshness window", async () => {
    emitUpdate(
      harness.eventBus,
      "old",
      new Date(NOW - AUTO_SESSION_TITLE_MAX_AGE_MS - 1000).toISOString(),
    );
    await settle();

    expect(harness.loadContext).not.toHaveBeenCalled();
    expect(harness.service.getOutcome("old")).toBe("skipped");
  });

  it("titles known sessions handed over at start when backfill is on", async () => {
    const backfill = fixture({ settings: { backfillExisting: true } });
    backfill.service.start();
    const old = new Date(
      NOW - AUTO_SESSION_TITLE_MAX_AGE_MS * 10,
    ).toISOString();

    backfill.service.backfill([
      { sessionId: "old-a", projectId: PROJECT_ID, activityAt: old },
      { sessionId: "old-b", projectId: PROJECT_ID, activityAt: old },
    ]);
    await settle();
    await settle();

    expect(backfill.titles.get("old-a")).toBe("Stripe anfragen");
    expect(backfill.titles.get("old-b")).toBe("Stripe anfragen");
  });

  it("keeps the age window and user titles for handed-over sessions", async () => {
    const plain = fixture({ customTitle: "Mein Titel" });
    plain.service.start();
    const old = new Date(
      NOW - AUTO_SESSION_TITLE_MAX_AGE_MS * 10,
    ).toISOString();

    plain.service.backfill([
      { sessionId: "old", projectId: PROJECT_ID, activityAt: old },
      { sessionId: "fresh", projectId: PROJECT_ID },
    ]);
    await settle();

    expect(plain.service.getOutcome("old")).toBe("skipped");
    expect(plain.service.getOutcome("fresh")).toBe("skipped");
    expect(plain.generateTitle).not.toHaveBeenCalled();
  });

  it("titles an old session when backfill is enabled", async () => {
    const backfill = fixture({ settings: { backfillExisting: true } });
    backfill.service.start();
    emitUpdate(
      backfill.eventBus,
      "old",
      new Date(NOW - AUTO_SESSION_TITLE_MAX_AGE_MS - 1000).toISOString(),
    );
    await settle();

    expect(backfill.titles.get("old")).toBe("Stripe anfragen");
  });

  it("waits for the trigger message count and retries on a later update", async () => {
    const early = fixture({ context: { messageCount: 1 } });
    early.service.start();
    emitUpdate(early.eventBus, "s1");
    await settle();

    expect(early.generateTitle).not.toHaveBeenCalled();
    expect(early.service.getOutcome("s1")).toBeUndefined();

    early.loadContext.mockResolvedValue({
      provider: "claude",
      fullTitle: "Kannst du bitte bei Stripe die Gebuehren anfragen?",
      lastAgentText: "Ich schreibe den Support an.",
      messageCount: 2,
    });
    emitUpdate(early.eventBus, "s1");
    await settle();

    expect(early.titles.get("s1")).toBe("Stripe anfragen");
  });

  it("waits past a bare slash command until a real prompt arrives", async () => {
    const setup = fixture({
      context: {
        fullTitle: "/effort",
        lastAgentText: undefined,
        messageCount: 2,
      },
    });
    setup.service.start();
    emitUpdate(setup.eventBus, "s1");
    await settle();

    expect(setup.generateTitle).not.toHaveBeenCalled();
    expect(setup.service.getOutcome("s1")).toBeUndefined();

    setup.loadContext.mockResolvedValue({
      provider: "claude",
      fullTitle: "Kannst du bitte bei Stripe die Gebuehren anfragen?",
      lastAgentText: "Ich schreibe den Support an.",
      messageCount: 4,
    });
    emitUpdate(setup.eventBus, "s1");
    await settle();

    expect(setup.titles.get("s1")).toBe("Stripe anfragen");
  });

  it("titles a skill command once the assistant has answered it", async () => {
    const skill = fixture({
      context: {
        fullTitle: "/code-review 42",
        lastAgentText: "Ich pruefe den Pull Request 42.",
      },
    });
    skill.service.start();
    emitUpdate(skill.eventBus, "s1");
    await settle();

    expect(skill.generateTitle).toHaveBeenCalledTimes(1);
  });

  it("marks a session failed when generation throws, and does not retry", async () => {
    const failing = fixture();
    failing.generateTitle.mockRejectedValue(new Error("provider down"));
    failing.service.start();
    emitUpdate(failing.eventBus, "s1");
    await settle();

    expect(failing.service.getOutcome("s1")).toBe("failed");
    expect(failing.setTitle).not.toHaveBeenCalled();

    emitUpdate(failing.eventBus, "s1");
    await settle();
    expect(failing.generateTitle).toHaveBeenCalledTimes(1);
  });

  it("does not store an unusable generated title", async () => {
    const junk = fixture();
    junk.generateTitle.mockResolvedValue({ text: '  "" \n' });
    junk.service.start();
    emitUpdate(junk.eventBus, "s1");
    await settle();

    expect(junk.setTitle).not.toHaveBeenCalled();
    expect(junk.service.getOutcome("s1")).toBe("failed");
  });

  it("stops listening after stop()", async () => {
    await harness.service.stop();
    emitUpdate(harness.eventBus, "s1");
    await settle();
    expect(harness.generateTitle).not.toHaveBeenCalled();
  });

  it("does not launch a helper when stopped during a context read", async () => {
    let finishRead!: (context: AutoTitleSessionContext) => void;
    harness.loadContext.mockReturnValueOnce(
      new Promise((resolve) => {
        finishRead = resolve;
      }),
    );
    emitUpdate(harness.eventBus, "s1");
    await settle();
    const stopped = harness.service.stop();
    finishRead({
      provider: "claude",
      fullTitle: "Fix the crash",
      messageCount: 2,
    });
    await stopped;
    await settle();
    expect(harness.generateTitle).not.toHaveBeenCalled();
    expect(harness.titles.size).toBe(0);
  });

  it("aborts active generation and drops queued titles on shutdown", async () => {
    let finishTitle!: (result: { text: string }) => void;
    harness.generateTitle.mockReturnValueOnce(
      new Promise((resolve) => {
        finishTitle = resolve;
      }),
    );
    emitUpdate(harness.eventBus, "s1");
    emitUpdate(harness.eventBus, "s2");
    await settle();
    const request = harness.generateTitle.mock.calls[0]?.[1] as
      | { signal: AbortSignal }
      | undefined;
    const stopped = harness.service.stop();
    // Even a provider which resolves after abort must not publish a title.
    finishTitle({ text: "Late result" });
    await stopped;
    await settle();
    expect(request?.signal.aborted).toBe(true);
    expect(harness.generateTitle).toHaveBeenCalledTimes(1);
    expect(harness.titles.size).toBe(0);
  });

  it("discards a helper result after automatic titles are disabled", async () => {
    let finishTitle!: (result: { text: string }) => void;
    harness.generateTitle.mockReturnValueOnce(
      new Promise((resolve) => {
        finishTitle = resolve;
      }),
    );
    emitUpdate(harness.eventBus, "s1");
    await settle();
    harness.settings.enabled = false;
    finishTitle({ text: "Late result" });
    await settle();
    expect(harness.titles.size).toBe(0);
  });
});

describe("buildTranscriptExcerpt", () => {
  it("labels the user and assistant turns", () => {
    expect(
      buildTranscriptExcerpt({
        provider: "claude",
        fullTitle: "Frage",
        lastAgentText: "Antwort",
        messageCount: 2,
      }),
    ).toBe("User:\nFrage\n\nAssistant:\nAntwort");
  });

  it("omits an absent agent turn", () => {
    expect(
      buildTranscriptExcerpt({
        provider: "claude",
        fullTitle: "Frage",
        messageCount: 1,
      }),
    ).toBe("User:\nFrage");
  });

  it("returns empty when there is nothing to title", () => {
    expect(
      buildTranscriptExcerpt({
        provider: "claude",
        fullTitle: null,
        messageCount: 0,
      }),
    ).toBe("");
  });
});
