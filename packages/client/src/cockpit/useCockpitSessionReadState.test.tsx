import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CockpitCatalogSession } from "./core/catalog";
import { useCockpitNowPreviews } from "./useCockpitNowPreviews";
import { useCockpitReadOnOpen } from "./useCockpitReadOnOpen";

const mocks = vi.hoisted(() => ({
  api: {
    markSessionSeen: vi.fn(async () => ({})),
    markSessionUnread: vi.fn(async () => ({})),
    refreshSessionPreview: vi.fn(async (): Promise<unknown> => ({})),
  },
  records: new Map<
    string,
    { hasUnread?: boolean; ownership?: { owner: string } }
  >(),
}));
vi.mock("../api/client", () => ({ api: mocks.api }));
vi.mock("../lib/clientSummaryStore", () => ({
  useSessionCollectionRecord: (id: string | undefined) =>
    id ? mocks.records.get(id) : undefined,
}));
const { api, records } = mocks;

beforeEach(() => {
  vi.clearAllMocks();
  records.clear();
});

describe("useCockpitReadOnOpen", () => {
  it("reads on each open, but not a turn that finishes while the session stays open", async () => {
    records.set("a", { hasUnread: true });
    const { rerender } = renderHook(
      ({ id }: { id?: string }) => useCockpitReadOnOpen(id),
      { initialProps: { id: "a" as string | undefined } },
    );
    await vi.waitFor(() =>
      expect(api.markSessionSeen).toHaveBeenCalledWith("a"),
    );

    records.set("a", { hasUnread: false });
    rerender({ id: "a" });
    records.set("a", { hasUnread: true });
    rerender({ id: "a" });
    await Promise.resolve();
    expect(api.markSessionSeen).toHaveBeenCalledTimes(1);

    // Via a session the list has not loaded (archived, beyond its page) and
    // back: both are opens.
    rerender({ id: "b" });
    rerender({ id: "a" });
    await vi.waitFor(() =>
      expect(api.markSessionSeen.mock.calls).toEqual([["a"], ["b"], ["a"]]),
    );
  });

  it("skips a session known to be read or owned by another program", async () => {
    records.set("a", { hasUnread: false });
    records.set("x", { hasUnread: true, ownership: { owner: "external" } });
    renderHook(() => useCockpitReadOnOpen("a"));
    renderHook(() => useCockpitReadOnOpen("x"));
    await Promise.resolve();
    expect(api.markSessionSeen).not.toHaveBeenCalled();
  });
});

function row(fields: Partial<CockpitCatalogSession>) {
  return {
    projectName: "P",
    session: {
      key: `local\0session\0${fields.id}`,
      id: "s",
      projectId: "p",
      title: "Session",
      pinned: false,
      status: "complete" as const,
      ...fields,
    },
  };
}

describe("useCockpitNowPreviews", () => {
  it("asks a row again after each turn, even while it shows older text", () => {
    const codex = (lastActivityAt: string) =>
      row({
        id: "codex",
        provider: "codex",
        lastActivityAt,
        preview: "Next step: Gib mir dein Go.",
      });
    const { rerender } = renderHook(({ rows }) => useCockpitNowPreviews(rows), {
      initialProps: { rows: [codex("2026-12-14T19:26:57Z")] },
    });
    rerender({ rows: [codex("2026-12-14T19:26:57Z")] });
    expect(api.refreshSessionPreview).toHaveBeenCalledTimes(1);

    rerender({ rows: [codex("2026-12-14T19:34:15Z")] });
    expect(api.refreshSessionPreview).toHaveBeenCalledTimes(2);
    expect(api.refreshSessionPreview).toHaveBeenLastCalledWith("p", "codex");
  });

  it("asks a failed row again with the next list update", async () => {
    api.refreshSessionPreview.mockRejectedValueOnce(new Error("offline"));
    const rows = [row({ id: "retry", lastActivityAt: "2026-12-14T19:00Z" })];
    const { rerender } = renderHook(({ rows }) => useCockpitNowPreviews(rows), {
      initialProps: { rows },
    });
    await Promise.resolve();
    await Promise.resolve();
    rerender({ rows: [...rows] });
    expect(api.refreshSessionPreview).toHaveBeenCalledTimes(2);
  });
});
