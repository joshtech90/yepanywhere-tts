import "../../test/cockpitActWarnings";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { I18nProvider } from "../i18n";
import { CockpitCatalog } from "./CockpitCatalog";
import type { CockpitCatalogView } from "./core/catalog";
import type { CockpitOrganizationController } from "./useCockpitOrganization";

afterEach(cleanup);

function catalogWithSessions(count: number): CockpitCatalogView {
  return {
    sourceKey: "local",
    sessionCount: count,
    projects: [
      {
        key: "local-project-atlas",
        id: "atlas",
        name: "Atlas",
        path: "/work/atlas",
        lastActivityAt: "2026-09-24T12:00:00.000Z",
        sessions: Array.from({ length: count }, (_, index) => ({
          key: `local-session-${index}`,
          id: `session-${index}`,
          projectId: "atlas",
          title: index === 0 ? "Release checklist" : `Fixture session ${index}`,
          provider: "claude",
          lastActivityAt: "2026-09-24T12:00:00.000Z",
          pinned: index === 0,
          status: index === 0 ? "active" : "complete",
        })),
      },
    ],
  };
}

function organization(): CockpitOrganizationController {
  return {
    activeViewId: null,
    pinError: false,
    pinnedOnly: false,
    pendingPins: new Set(),
    views: [],
    activateView: vi.fn(),
    clearActiveView: vi.fn(),
    removeView: vi.fn(),
    saveView: vi.fn(),
    setPinnedOnly: vi.fn(),
    togglePin: vi.fn(async () => true),
    renameSession: vi.fn(async () => true),
    archiveSession: vi.fn(async () => true),
    unarchiveSession: vi.fn(async () => true),
  };
}

function CatalogHarness({
  catalog,
  organizationController = organization(),
  path = "/cockpit",
}: {
  catalog: CockpitCatalogView;
  organizationController?: CockpitOrganizationController;
  path?: string;
}) {
  const catalogElement = (
    <CockpitCatalog
      basePath=""
      catalog={catalog}
      error={null}
      hasMore={false}
      loading={false}
      onLoadMore={vi.fn(async () => {})}
      organization={organizationController}
    />
  );
  return (
    <MemoryRouter initialEntries={[path]}>
      <I18nProvider>
        <Routes>
          <Route path="/cockpit" element={catalogElement} />
          <Route
            path="/cockpit/projects/:projectId/sessions/:sessionId"
            element={catalogElement}
          />
        </Routes>
      </I18nProvider>
    </MemoryRouter>
  );
}

describe("Cockpit catalog", () => {
  it("leads with favourites, then the remaining sessions by time", () => {
    render(<CatalogHarness catalog={catalogWithSessions(3)} />);

    const favorites = screen.getByRole("region", { name: "Favorites" });
    expect(favorites.textContent).toContain("Release checklist");
    expect(favorites.textContent).not.toContain("Fixture session 1");
    // Every row names its provider by logo and in its accessible name.
    expect(favorites.querySelector('svg[data-brand="claude"]')).not.toBeNull();
    expect(
      screen.getByRole("link", { name: /Release checklist, Claude,/ }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /favorites/i })).toBeNull();
    const others = screen.getByRole("region", { name: "Recent sessions" });
    expect(others.textContent).toContain("Fixture session 1");
    expect(others.textContent).toContain("Atlas");
    expect(screen.getByRole("img", { name: "Working" })).toBeTruthy();
    expect(screen.queryByText("Finished")).toBeNull();
  });

  it("offers favourite, rename and archive from the context menu", async () => {
    const controller = organization();
    render(
      <CatalogHarness
        catalog={catalogWithSessions(2)}
        organizationController={controller}
      />,
    );

    fireEvent.contextMenu(
      screen.getByText("Release checklist").closest("a") as HTMLElement,
      { clientX: 40, clientY: 50 },
    );
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual(["Remove from favorites", "Rename", "Hide"]);
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Remove from favorites" }),
    );
    expect(controller.togglePin).toHaveBeenCalledWith("session-0", false);

    fireEvent.contextMenu(
      screen.getByText("Fixture session 1").closest("a") as HTMLElement,
      { clientX: 40, clientY: 90 },
    );
    // An idle session hides at once; only a working one asks first.
    fireEvent.click(screen.getByRole("menuitem", { name: "Hide" }));
    await vi.waitFor(() =>
      expect(controller.archiveSession).toHaveBeenCalledWith("session-1"),
    );

    fireEvent.contextMenu(
      screen.getByText("Release checklist").closest("a") as HTMLElement,
      { clientX: 40, clientY: 50 },
    );
    fireEvent.click(screen.getByRole("menuitem", { name: "Hide" }));
    expect(controller.archiveSession).not.toHaveBeenCalledWith("session-0");
    fireEvent.click(screen.getByRole("button", { name: "Hide" }));
    await vi.waitFor(() =>
      expect(controller.archiveSession).toHaveBeenCalledWith("session-0"),
    );
  });

  it("marks the open session like a hovered row", () => {
    render(
      <CatalogHarness
        catalog={catalogWithSessions(3)}
        path="/cockpit/projects/atlas/sessions/session-1"
      />,
    );

    const open = screen.getByText("Fixture session 1").closest("a");
    expect(open?.getAttribute("aria-current")).toBe("page");
    expect(document.querySelectorAll('a[aria-current="page"]')).toHaveLength(1);
    expect(
      screen
        .getByText("Release checklist")
        .closest("a")
        ?.getAttribute("aria-current"),
    ).toBeNull();
  });
});
