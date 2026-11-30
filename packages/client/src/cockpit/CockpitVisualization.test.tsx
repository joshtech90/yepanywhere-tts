import { SERVER_CAPABILITIES } from "@yep-anywhere/shared";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { CockpitVisualization } from "./CockpitVisualization";

vi.mock("../contexts/SourceRuntimeContext", () => ({
  useCurrentSourceRuntime: () => ({ sourceKey: "relay:fixture" }),
}));

vi.mock("../hooks/useVersion", () => ({
  useRetainedVersionInfo: () => ({
    capabilities: [SERVER_CAPABILITIES.artifactRelayPreview.name],
  }),
}));

vi.mock("../hooks/useLocalFileScope", () => ({
  useLocalFileScope: () => ({ sessionId: "session-1" }),
}));

it("opens the session-scoped artifact beneath the hosted router basename", () => {
  render(
    <MemoryRouter
      basename="/remote"
      initialEntries={["/remote/relay/host-1/cockpit"]}
    >
      <I18nProvider>
        <CockpitVisualization
          path="/project/chart.html"
          title="Chart"
          href="/relay/host-1/projects/project-1/file?path=%2Fproject%2Fchart.html"
          fallbackHtml=""
          onToggle={() => {}}
        />
      </I18nProvider>
    </MemoryRouter>,
  );

  const link = screen.getByRole("link", { name: "Open in file viewer" });
  expect(link.getAttribute("href")).toBe(
    "/remote/relay/host-1/projects/project-1/file?path=%2Fproject%2Fchart.html&sessionId=session-1",
  );
});
