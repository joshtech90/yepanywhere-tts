import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { forgetCockpitPeer, useCockpitPeerConfig } from "./CockpitHostSwitch";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  forgetCockpitPeer();
  localStorage.clear();
});

describe("Cockpit host discovery", () => {
  it("recovers the host switch when an offline page reconnects", async () => {
    const fetch = vi
      .fn()
      .mockRejectedValueOnce(new TypeError("Network unavailable"))
      .mockResolvedValue(
        new Response(
          JSON.stringify({
            label: "aihub",
            url: "https://aihub.example.ts.net/cockpit",
          }),
        ),
      );
    vi.stubGlobal("fetch", fetch);
    const { result } = renderHook(() => useCockpitPeerConfig());
    await act(async () => {});
    expect(result.current).toBeNull();
    act(() => window.dispatchEvent(new Event("online")));
    await waitFor(() => expect(result.current?.peer?.label).toBe("aihub"));
  });

  it("offers the remembered other machine at once while this one is down", async () => {
    const peer = {
      label: "aihub",
      url: "https://aihub.example.ts.net/cockpit",
    };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(JSON.stringify(peer))),
    );
    const first = renderHook(() => useCockpitPeerConfig());
    await waitFor(() =>
      expect(first.result.current?.peer?.label).toBe("aihub"),
    );
    first.unmount();

    forgetCockpitPeer();
    // A sleeping machine over the tailnet may never answer at all.
    vi.stubGlobal(
      "fetch",
      vi.fn(() => new Promise(() => {})),
    );
    const later = renderHook(() => useCockpitPeerConfig());
    await waitFor(() => expect(later.result.current?.peer?.url).toBe(peer.url));
  });

  it("keeps a plain install without a peer file at a single request", async () => {
    const fetch = vi.fn().mockResolvedValue(
      new Response("<!doctype html>", {
        headers: { "content-type": "text/html" },
      }),
    );
    vi.stubGlobal("fetch", fetch);
    const { result } = renderHook(() => useCockpitPeerConfig());
    await act(async () => {});
    act(() => window.dispatchEvent(new Event("online")));
    await act(async () => {});
    expect(result.current?.peer).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
