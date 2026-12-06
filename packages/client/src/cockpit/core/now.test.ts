import { describe, expect, it } from "vitest";
import type {
  ProviderRuntimeStatusRecord,
  SessionCollectionRecord,
} from "../../lib/clientSummaryCollections";
import { createCockpitCatalog } from "./catalog";
import {
  COCKPIT_NOW_FRESH_LIMIT,
  createCockpitNow,
  nextCockpitSession,
} from "./now";

const NOW = Date.parse("2026-12-06T12:00:00Z");

function at(minutesAgo: number): string {
  return new Date(NOW - minutesAgo * 60_000).toISOString();
}

function session(
  id: string,
  fields: Partial<SessionCollectionRecord>,
): SessionCollectionRecord {
  return { id, projectId: "p", observedAt: 1, ...fields };
}

function failed(id: string): [string, ProviderRuntimeStatusRecord] {
  return [
    id,
    {
      sessionId: id,
      status: {
        kind: "terminal",
        provider: "claude",
        reason: "server_error",
        message: "fixture failure",
        occurredAt: at(5),
        source: "fixture",
      },
      observedAt: 1,
    },
  ];
}

function nowView(sessions: SessionCollectionRecord[], failures: string[] = []) {
  const catalog = createCockpitCatalog({
    sourceKey: "host",
    projects: [],
    sessions,
    providerRuntimeBySessionId: new Map(failures.map(failed)),
    connection: "online",
    now: NOW,
  });
  return createCockpitNow(catalog, NOW);
}

const ids = (rows: { session: { id: string } }[]) =>
  rows.map((row) => row.session.id);

describe("Cockpit now overview", () => {
  it("sorts each block as a queue and walks waiting before unread", () => {
    const view = nowView([
      session("read", { updatedAt: at(5), hasUnread: false }),
      session("fresh-new", { updatedAt: at(10), hasUnread: true }),
      session("fresh-old", { updatedAt: at(90), hasUnread: true }),
      session("question", {
        updatedAt: at(3),
        pendingInputType: "user-question",
      }),
      session("approval", {
        updatedAt: at(40),
        pendingInputType: "tool-approval",
      }),
      session("working", {
        updatedAt: at(1),
        lastHumanTurnAt: at(30),
        activity: "in-turn",
        lastAgentText: "Baue gerade",
      }),
    ]);

    expect(ids(view.waiting)).toEqual(["approval", "question"]);
    expect(ids(view.working)).toEqual(["working"]);
    expect(view.working[0]?.session.activeSince).toBe(at(30));
    expect(ids(view.fresh)).toEqual(["fresh-old", "fresh-new"]);
    expect(nextCockpitSession(view)?.session.id).toBe("approval");
    expect(nextCockpitSession(view, "approval")?.session.id).toBe("question");
  });

  it("sorts finished sessions by their closing line", () => {
    const view = nowView([
      session("done", {
        updatedAt: at(4),
        hasUnread: true,
        lastAgentText: "Alles gebaut.\nNext step: Nichts, läuft schon.",
      }),
      session("ask", {
        updatedAt: at(6),
        hasUnread: true,
        lastAgentText:
          "Zwei Wege.\nNext step: Sag mir, ob A oder B.\nOrchestrierung: 100% Claude",
      }),
      session("gave-up", {
        updatedAt: at(8),
        hasUnread: true,
        lastAgentText: "Next step: Abgebrochen, Zugang fehlt; bitte Passwort.",
      }),
      session("plain", {
        updatedAt: at(10),
        hasUnread: true,
        lastAgentText: "Kurze Antwort.",
      }),
      session("ask-read", {
        updatedAt: at(2),
        hasUnread: false,
        lastAgentText: "Next step: Sag mir, ob A oder B.",
      }),
    ]);

    expect(ids(view.waiting)).toEqual(["gave-up", "ask"]);
    expect(view.waiting[1]?.session.nextStep).toBe("Sag mir, ob A oder B.");
    expect(ids(view.fresh)).toEqual(["plain", "done"]);
    expect(view.fresh[1]?.session.outcome).toBe("done");
    expect(ids(view.needText)).toEqual(["gave-up", "ask", "plain", "done"]);
    expect(nextCockpitSession(view)?.session.id).toBe("gave-up");
  });

  it("keeps old unread sessions out and caps the fresh block", () => {
    const sessions = [
      session("ancient", { updatedAt: at(48 * 60), hasUnread: true }),
      ...Array.from({ length: COCKPIT_NOW_FRESH_LIMIT + 2 }, (_, index) =>
        session(`fresh-${index}`, {
          updatedAt: at(index + 1),
          hasUnread: true,
        }),
      ),
    ];
    const view = nowView(sessions);

    expect(view.fresh).toHaveLength(COCKPIT_NOW_FRESH_LIMIT);
    expect(view.freshHidden).toBe(2);
    // Hidden ones still get their text read: one may need the user.
    expect(view.needText).toHaveLength(COCKPIT_NOW_FRESH_LIMIT + 2);
    expect(ids(view.fresh)).not.toContain("ancient");
  });

  it("drops old failures and other programs' sessions from the queue", () => {
    const view = nowView(
      [
        session("old-failure", { updatedAt: at(48 * 60) }),
        session("new-failure", { updatedAt: at(5) }),
        session("terminal", {
          updatedAt: at(5),
          hasUnread: true,
          ownership: { owner: "external" },
        }),
      ],
      ["old-failure", "new-failure"],
    );

    expect(ids(view.waiting)).toEqual(["new-failure"]);
    expect(view.fresh).toEqual([]);
  });

  it("does not call a waiting or working session unread", () => {
    const view = nowView([
      session("asking", {
        updatedAt: at(2),
        hasUnread: true,
        pendingInputType: "user-question",
        lastAgentText: "Soll ich   weitermachen?\nJa oder nein",
      }),
      session("busy", {
        updatedAt: at(2),
        hasUnread: true,
        activity: "in-turn",
      }),
    ]);

    expect(view.fresh).toEqual([]);
    expect(view.waiting[0]?.session.unread).toBe(false);
    expect(view.waiting[0]?.session.preview).toBe(
      "Soll ich weitermachen? Ja oder nein",
    );
    expect(view.working[0]?.session.unread).toBe(false);
  });
});
