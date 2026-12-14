import { renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CockpitCatalogSession, CockpitCatalogView } from "./core/catalog";
import { useCockpitNowPreviews } from "./useCockpitNowPreviews";
import { useCockpitReadOnOpen } from "./useCockpitReadOnOpen";

const api = vi.hoisted(() => ({
  markSessionSeen: vi.fn(async () => ({})),
  markSessionUnread: vi.fn(async () => ({})),
  refreshSessionPreview: vi.fn(async () => ({})),
}));
vi.mock("../api/client", () => ({ api }));

beforeEach(() => vi.clearAllMocks());

function row(fields: Partial<CockpitCatalogSession>): CockpitCatalogSession {
  return {
    key: `local\0session\0${fields.id ?? "s1"}`,
    id: "s1",
    projectId: "p",
    title: "Session",
    pinned: false,
    status: "complete",
    ...fields,
  };
}

function catalog(...sessions: CockpitCatalogSession[]): CockpitCatalogView {
  return {
    sourceKey: "local",
    sessionCount: sessions.length,
    projects: [{ key: "p", id: "p", name: "P", path: "/p", sessions }],
  } as CockpitCatalogView;
}

describe("useCockpitReadOnOpen", () => {
  it("reads an unread session on opening, but not a later turn while it stays open", async () => {
    const { rerender } = renderHook(
      ({ view, id }: { view: CockpitCatalogView; id?: string }) =>
        useCockpitReadOnOpen(view, id),
      {
        initialProps: {
          view: catalog(row({ unread: true })),
          id: "s1" as string | undefined,
        },
      },
    );
    await vi.waitFor(() =>
      expect(api.markSessionSeen).toHaveBeenCalledWith("s1"),
    );

    // The next turn finishes while the session stays on screen.
    rerender({ view: catalog(row({ unread: false })), id: "s1" });
    rerender({ view: catalog(row({ unread: true })), id: "s1" });
    await Promise.resolve();
    expect(api.markSessionSeen).toHaveBeenCalledTimes(1);

    // Coming back to it is a new open.
    rerender({ view: catalog(row({ unread: true })), id: undefined });
    rerender({ view: catalog(row({ unread: true })), id: "s1" });
    await vi.waitFor(() =>
      expect(api.markSessionSeen).toHaveBeenCalledTimes(2),
    );
  });

  it("waits for the list before deciding, and leaves read sessions alone", async () => {
    const { rerender } = renderHook(
      ({ view }) => useCockpitReadOnOpen(view, "s1"),
      { initialProps: { view: catalog() } },
    );
    rerender({ view: catalog(row({ unread: true })) });
    await vi.waitFor(() =>
      expect(api.markSessionSeen).toHaveBeenCalledTimes(1),
    );

    renderHook(() => useCockpitReadOnOpen(catalog(row({ id: "s2" })), "s2"));
    await Promise.resolve();
    expect(api.markSessionSeen).toHaveBeenCalledTimes(1);
  });
});

describe("useCockpitNowPreviews", () => {
  it("asks a Codex row again after each turn, even while it shows older text", () => {
    const codex = (lastActivityAt: string) => ({
      projectName: "P",
      session: row({
        id: "codex",
        provider: "codex",
        lastActivityAt,
        preview: "Next step: Gib mir dein Go.",
      }),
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

  it("leaves Claude rows with text alone; they stay fresh on their own", () => {
    renderHook(() =>
      useCockpitNowPreviews([
        {
          projectName: "P",
          session: row({
            id: "claude",
            provider: "claude",
            lastActivityAt: "2026-12-14T19:34:15Z",
            preview: "Next step: Nichts, fertig.",
          }),
        },
      ]),
    );
    expect(api.refreshSessionPreview).not.toHaveBeenCalled();
  });
});
