import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setInlineMediaExpandedPreference } from "../hooks/useInlineMedia";
import { I18nProvider } from "../i18n";
import { CockpitMarkdown } from "./CockpitMarkdown";

const writeClipboardText = vi.hoisted(() => vi.fn(async () => true));
vi.mock("../lib/clipboard", () => ({ writeClipboardText }));

it("gives Cockpit code blocks the copy control that copies the code verbatim", async () => {
  const { container } = render(
    <I18nProvider>
      <CockpitMarkdown
        html={
          '<p>Start:</p><pre><code class="language-bash">cd ~/app\npnpm dev</code></pre>'
        }
        onVisualizationToggle={() => {}}
        visualizationsEnabled={false}
      />
    </I18nProvider>,
  );

  const copy = container.querySelector<HTMLElement>(
    "pre > [data-ya-code-copy]",
  );
  expect(copy?.getAttribute("aria-label")).toBe("Copy code");
  fireEvent.click(copy!);
  expect(writeClipboardText).toHaveBeenCalledWith("cd ~/app\npnpm dev");
  await waitFor(() => expect(copy?.dataset.yaCodeCopied).toBe("true"));
});

afterEach(() => {
  cleanup();
  setInlineMediaExpandedPreference(false);
  vi.unstubAllGlobals();
});

it("shows reply images right away and opens them large on tap", async () => {
  // Cockpit expands reply images even when the classic transcript keeps
  // inline media collapsed (Joscha 03.12.2026).
  setInlineMediaExpandedPreference(false);
  const fetchMock = vi.fn(
    async () => new Response(new Blob(["png"], { type: "image/png" })),
  );
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("URL", {
    ...URL,
    createObjectURL: vi.fn(() => "blob:preview"),
    revokeObjectURL: vi.fn(),
  });
  // Shape as the server renders `![Login page](</tmp/login.png>)`.
  const html =
    '<p>Hier:</p><p><span class="local-media-link-group"><button type="button" class="local-media-inline-toggle" data-media-path="/tmp/login.png" data-media-type="image" data-expanded="false" aria-label="Expand image" aria-expanded="false" title="Expand inline preview">+</button><a href="/api/local-image?path=%2Ftmp%2Flogin.png" class="local-media-link" data-media-type="image" data-ya-resource="local-media" data-ya-path="/tmp/login.png" data-ya-media-type="image">Login page<span class="local-media-type">(image)</span></a></span><span class="local-media-inline-preview" data-media-path="/tmp/login.png" data-media-type="image" data-expanded="false"></span></p>';
  const { container } = render(
    <I18nProvider>
      <CockpitMarkdown
        html={html}
        projectId="project"
        sessionId="session"
        onVisualizationToggle={() => {}}
        visualizationsEnabled={false}
      />
    </I18nProvider>,
  );

  await screen.findByRole("button", { name: "Open login.png" });
  expect(
    container
      .querySelector(".local-media-inline-preview")
      ?.getAttribute("data-expanded"),
  ).toBe("true");
  expect(fetchMock).toHaveBeenCalledTimes(1);

  // A rerun of the loader (here a changed inline-media setting) revokes
  // the first blob URL, so the image must load again rather than go blank.
  act(() => setInlineMediaExpandedPreference(true));
  await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
  const reloaded = await screen.findByRole("button", {
    name: "Open login.png",
  });

  fireEvent.click(reloaded);
  const dialog = screen.getByRole("dialog");
  expect(dialog.textContent).toContain("login.png");
  expect(
    await within(dialog).findByRole("img", { name: "login.png" }),
  ).toBeTruthy();
});
