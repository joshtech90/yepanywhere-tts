import { fireEvent, render, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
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
