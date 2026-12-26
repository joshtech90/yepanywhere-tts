import { act, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useCockpitCatalog } from "./useCockpitCatalog";

const records = vi.hoisted(() => ({
  recent: [
    {
      id: "recent",
      projectId: "atlas",
      title: "Recent work",
      provider: "claude",
      updatedAt: "2026-11-22T12:00:00.000Z",
      ownership: { owner: "none" },
    },
    {
      id: "unpinned-old",
      projectId: "atlas",
      title: "Just unpinned",
      provider: "claude",
      isStarred: false,
      updatedAt: "2026-11-21T12:00:00.000Z",
      ownership: { owner: "none" },
    },
  ],
  starred: [
    {
      id: "pinned-old",
      projectId: "atlas",
      title: "Offene Punkte",
      provider: "claude",
      isStarred: true,
      updatedAt: "2026-11-09T12:00:00.000Z",
      ownership: { owner: "none" },
    },
    {
      id: "pinned-archived",
      projectId: "atlas",
      title: "Archived pin",
      provider: "claude",
      isStarred: true,
      isArchived: true,
      updatedAt: "2026-11-01T12:00:00.000Z",
      ownership: { owner: "none" },
    },
  ],
}));

const feedOptions = vi.hoisted(() => [] as Array<Record<string, unknown>>);

vi.mock("../contexts/SourceRuntimeContext", () => ({
  useCurrentSourceRuntime: () => ({ sourceKey: "local" }),
}));

vi.mock("../hooks/useProjects", () => ({
  useProjects: () => ({ loading: false, error: null, projects: [] }),
}));

vi.mock("./useCockpitOrganization", () => ({
  useCockpitOrganization: () => ({}),
}));

vi.mock("../hooks/useGlobalSessionsFeed", () => ({
  useGlobalSessionsFeed: (options: Record<string, unknown>) => {
    feedOptions.push(options);
    return {
      query: options.starred ? "starred" : "recent",
      error: null,
      loading: false,
      hasMore: morePages.value,
      loadMore: vi.fn(async () => {}),
    };
  },
}));

vi.mock("../lib/clientSummaryStore", () => ({
  useClientSummaryState: () => ({
    providerRuntime: { bySessionId: new Map() },
  }),
  useSessionCollectionQueryRecords: (query: "recent" | "starred") =>
    records[query],
}));

const morePages = vi.hoisted(() => ({ value: true }));

const acting = vi.hoisted(() => ({ username: null as string | null }));

vi.mock("../hooks/useActingPrincipal", () => ({
  useActingPrincipal: () => ({
    principal: { username: acting.username },
    resolved: true,
  }),
}));

vi.mock("../hooks/useSidebarSessionOrder", () => ({
  useSidebarSessionOrder: (
    sessions: Array<{
      id: string;
      isStarred?: boolean;
      createdByUser?: string;
    }>,
    starred: Array<{ id: string }>,
    _categorized: unknown,
    groupByCreator = false,
  ) => ({
    starred,
    recent: sessions.filter(
      (session) =>
        !session.isStarred && !(groupByCreator && session.createdByUser),
    ),
    older: [],
  }),
}));

const catalogInput = vi.hoisted(() => ({
  orderedSessionIds: [] as string[],
  now: 0,
}));

vi.mock("./core/catalog", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./core/catalog")>()),
  createCockpitCatalog: (input: {
    orderedSessionIds: string[];
    now: number;
  }) => {
    catalogInput.orderedSessionIds = input.orderedSessionIds;
    catalogInput.now = input.now;
    return {};
  },
}));

describe("useCockpitCatalog", () => {
  it("leaves limited users' sessions out of the superuser's Cockpit", () => {
    const own = {
      id: "kati-chat",
      projectId: "katharina",
      title: "Mails",
      provider: "claude",
      createdByUser: "kati",
      updatedAt: "2026-11-22T13:00:00.000Z",
      ownership: { owner: "none" },
    };
    const ownPin = { ...own, id: "kati-pin", isStarred: true };
    records.recent.push(own);
    records.starred.push(ownPin);
    try {
      renderHook(() => useCockpitCatalog("ready" as never));
      expect(catalogInput.orderedSessionIds).not.toContain("kati-chat");
      expect(catalogInput.orderedSessionIds).not.toContain("kati-pin");
      acting.username = "kati";
      renderHook(() => useCockpitCatalog("ready" as never));
      expect(catalogInput.orderedSessionIds).toContain("kati-chat");
      expect(catalogInput.orderedSessionIds).toContain("kati-pin");
    } finally {
      acting.username = null;
      records.recent.pop();
      records.starred.pop();
    }
  });

  it("keeps pins that fell out of the recent page", () => {
    renderHook(() => useCockpitCatalog("ready" as never));

    expect(feedOptions.at(-1)).toMatchObject({ starred: true, enabled: true });
    // The old pin comes first; archived pins and unpinned rows stay out of
    // the pinned section.
    expect(catalogInput.orderedSessionIds).toEqual([
      "pinned-old",
      "recent",
      "unpinned-old",
    ]);
  });

  it("reads no separate pins while the recent page holds every session", () => {
    morePages.value = false;
    try {
      renderHook(() => useCockpitCatalog("ready" as never));
      expect(feedOptions.at(-1)).toMatchObject({
        starred: true,
        enabled: false,
      });
    } finally {
      morePages.value = true;
    }
  });

  it("refreshes only at the external session freshness deadline", () => {
    vi.useFakeTimers();
    const session = records.recent[0]!;
    const original = session.ownership;
    session.ownership = { owner: "external" };
    try {
      const expiresAt = Date.parse(session.updatedAt) + 120_000;
      vi.setSystemTime(expiresAt - 1000);
      const view = renderHook(() => useCockpitCatalog("ready" as never));
      try {
        act(() => vi.advanceTimersByTime(999));
        expect(catalogInput.now).toBe(expiresAt - 1000);
        act(() => vi.advanceTimersByTime(1));
        expect(catalogInput.now).toBe(expiresAt);
        act(() => vi.advanceTimersByTime(120_000));
        expect(catalogInput.now).toBe(expiresAt);
      } finally {
        view.unmount();
      }
    } finally {
      session.ownership = original;
      vi.useRealTimers();
    }
  });
});
