import { describe, expect, it } from "vitest";
import { parseCockpitPeer, parseCockpitPeerConfig } from "./peer";

describe("parseCockpitPeer", () => {
  it("reads a peer; without an icon the button draws its own", () => {
    expect(
      parseCockpitPeer({
        label: " aihub ",
        url: "https://aihub.example.ts.net:3400/cockpit",
      }),
    ).toEqual({
      label: "aihub",
      url: "https://aihub.example.ts.net:3400/cockpit",
      icon: null,
    });
  });

  it("keeps only an icon served by this Cockpit itself", () => {
    const peer = (icon: string) =>
      parseCockpitPeer({
        label: "Mac",
        url: "https://mac.example.ts.net:3400/cockpit",
        icon,
      })?.icon;
    expect(peer("/cockpit-peer-icon.png?v=1")).toBe(
      "/cockpit-peer-icon.png?v=1",
    );
    // The content policy would block these, leaving a broken image.
    expect(peer("https://mac.example.ts.net:3400/icon-192.png")).toBeNull();
    expect(peer("//mac.example.ts.net/icon-192.png")).toBeNull();
    expect(peer("data:image/png,")).toBeNull();
    expect(peer("/\\mac.example.ts.net/icon-192.png")).toBeNull();
  });

  it("means no peer for missing, malformed or non-web entries", () => {
    for (const raw of [
      null,
      "<!doctype html>",
      {},
      { label: "", url: "https://a.example/" },
      { label: "x".repeat(25), url: "https://a.example/" },
      { label: "aihub" },
      { label: "aihub", url: "cockpit" },
      { label: "aihub", url: "javascript:alert(1)" },
    ]) {
      expect(parseCockpitPeer(raw)).toBeNull();
    }
  });

  it("offers no switch to the Cockpit already on screen", () => {
    expect(
      parseCockpitPeer(
        { label: "Mac", url: "https://mac.example:3400/cockpit" },
        "https://mac.example:3400",
      ),
    ).toBeNull();
  });
});

describe("Cockpit machine names", () => {
  it("keeps the name of this machine independent of the switch target", () => {
    const url = "https://aihub.example.ts.net/cockpit";
    expect(
      parseCockpitPeerConfig({ selfLabel: " Mac ", label: "aihub", url }),
    ).toEqual({ peer: { label: "aihub", url, icon: null }, selfLabel: "Mac" });
    expect(parseCockpitPeerConfig({ selfLabel: " aihub " })).toEqual({
      peer: null,
      selfLabel: "aihub",
    });
    expect(
      parseCockpitPeerConfig(
        { selfLabel: "aihub", label: "aihub", url },
        new URL(url).origin,
      ),
    ).toEqual({ peer: null, selfLabel: "aihub" });
  });

  it.each([123, " ", "a".repeat(25)])(
    "ignores an invalid local name %j",
    (selfLabel) => {
      const peer = { label: "Mac", url: "https://mac.example.ts.net/cockpit" };
      expect(parseCockpitPeerConfig({ ...peer, selfLabel })).toEqual({
        peer: { ...peer, icon: null },
        selfLabel: undefined,
      });
    },
  );
});
