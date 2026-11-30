import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { I18nProvider } from "../../i18n";
import { InlineArtifactPreview } from "../InlineArtifactPreview";

const runtime = vi.hoisted(() => ({
  sourceKey: "relay:fixture",
  transport: { fetch: vi.fn(), fetchStream: vi.fn() },
}));

vi.mock("../../contexts/SourceRuntimeContext", () => ({
  useCurrentSourceRuntime: () => runtime,
}));

afterEach(() => {
  cleanup();
  runtime.transport.fetch.mockReset();
  runtime.transport.fetchStream.mockReset();
});

it("cancels an admitted relay response body when the preview closes", async () => {
  const cancel = vi.fn();
  const pull = vi.fn();
  const response = new Response(
    new ReadableStream<Uint8Array>({
      pull,
      cancel,
    }),
  );
  runtime.transport.fetch.mockResolvedValueOnce({
    id: "lease-1",
    entry: "chart.html",
    expiresAt: Date.now() + 60_000,
    inline: true,
  });
  runtime.transport.fetch.mockResolvedValueOnce({});
  runtime.transport.fetchStream.mockResolvedValueOnce(response);

  const { unmount } = render(
    <I18nProvider>
      <InlineArtifactPreview
        path="/chart.html"
        title="Chart"
        sessionId="session-1"
      />
    </I18nProvider>,
  );
  await waitFor(() => expect(response.body?.locked).toBe(true));
  unmount();
  await waitFor(() =>
    expect(runtime.transport.fetch).toHaveBeenLastCalledWith(
      "/sessions/session-1/artifact-previews/lease-1",
      expect.objectContaining({ method: "DELETE" }),
    ),
  );
  expect(cancel).toHaveBeenCalledTimes(1);
  expect(response.body?.locked).toBe(false);
});

it("does not fetch a regular directory grant returned by an older server", async () => {
  runtime.transport.fetch.mockResolvedValueOnce({
    id: "regular-lease",
    entry: "chart.html",
    expiresAt: Date.now() + 60_000,
  });
  runtime.transport.fetch.mockResolvedValueOnce({});
  render(
    <I18nProvider>
      <InlineArtifactPreview
        path="/chart.html"
        title="Chart"
        sessionId="session-1"
      />
    </I18nProvider>,
  );
  await screen.findByText("Interactive preview unavailable.");
  await waitFor(() =>
    expect(runtime.transport.fetch).toHaveBeenLastCalledWith(
      "/sessions/session-1/artifact-previews/regular-lease",
      expect.objectContaining({ method: "DELETE" }),
    ),
  );
  expect(runtime.transport.fetchStream).not.toHaveBeenCalled();
});
