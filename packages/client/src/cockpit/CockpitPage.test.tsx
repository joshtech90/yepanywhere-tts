import "../../test/cockpitActWarnings";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import { I18nProvider } from "../i18n";
import { UI_KEYS } from "../lib/storageKeys";
import { forgetCockpitPeer } from "./CockpitHostSwitch";
import { useCockpitDrawerOpener } from "./CockpitMobileDrawer";
import { CockpitPage, CockpitShell } from "./CockpitPage";
import {
  COCKPIT_APPEARANCE_STORAGE_KEY,
  DEFAULT_COCKPIT_APPEARANCE,
} from "./core/appearance";
import { readCockpitReturn } from "./core/navigation";
import type { CockpitShellState } from "./core/shellState";
import type { CockpitCatalogData } from "./useCockpitCatalog";

const pageMocks = vi.hoisted(() => {
  const getSnapshot = vi.fn(() => ({
    kind: "secure",
    state: "ready" as const,
    channels: [],
  }));
  const subscribe = vi.fn(() => () => {});
  return {
    getSnapshot,
    subscribe,
    runtime: {
      sourceKey: "local",
      transport: { status: { getSnapshot, subscribe } },
    },
    search: {
      results: [],
      support: "title-only",
      loadedSessionCount: 0,
      catalogLoading: false,
      catalogHasMore: false,
      contentRunning: false,
      partialSessions: [],
      unsupportedProviderSessionCount: 0,
      error: null,
    },
    catalogData: {
      catalog: { sourceKey: "local", projects: [], sessionCount: 0 },
      error: null,
      loading: false,
      hasMore: false,
      loadMore: vi.fn(async () => {}),
      organization: {
        activeViewId: null,
        pinError: false,
        pinnedOnly: false,
        pendingPins: new Set<string>(),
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
      },
    },
  };
});

vi.mock("../contexts/SourceRuntimeContext", () => ({
  useCurrentSourceRuntime: () => pageMocks.runtime,
}));

vi.mock("../hooks/useRemoteBasePath", () => ({
  useRemoteBasePath: () => "",
}));

vi.mock("./useCockpitCatalog", () => ({
  useCockpitCatalog: () => pageMocks.catalogData,
}));

vi.mock("./useCockpitSearch", () => ({
  useCockpitSearch: () => pageMocks.search,
}));

// The home overview lists queued sessions; this shell test has none.
vi.mock("../hooks/useProjectQueues", () => ({
  useProjectQueues: () => ({
    items: [],
    dispatchState: { status: "running" },
    deleteItem: async () => {},
    retryItem: async () => {},
    resumeDispatch: async () => {},
  }),
}));

vi.mock("./CockpitCodexUpdateNotice", () => ({
  CockpitCodexUpdateNotice: () => null,
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
beforeEach(() => {
  localStorage.setItem(UI_KEYS.locale, "en");
  localStorage.removeItem(COCKPIT_APPEARANCE_STORAGE_KEY);
  pageMocks.runtime.sourceKey = "local";
  pageMocks.search.loadedSessionCount = 0;
  // No deployment names a second Cockpit unless a test says so.
  forgetCockpitPeer();
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response("<!doctype html>", { status: 200 })),
  );
});

function stubCockpitPeer() {
  vi.stubGlobal(
    "fetch",
    vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            label: "aihub",
            url: "https://aihub.example.ts.net:3400/cockpit",
            icon: "/cockpit-peer-icon.png",
          }),
          { status: 200 },
        ),
    ),
  );
}

function renderPage() {
  return render(
    <MemoryRouter initialEntries={["/cockpit"]}>
      <I18nProvider>
        <CockpitPage />
      </I18nProvider>
    </MemoryRouter>,
  );
}

function DrawerProbe() {
  const openDrawer = useCockpitDrawerOpener();
  return openDrawer ? (
    <button data-cockpit-drawer-opener="" onClick={openDrawer} type="button">
      Open drawer
    </button>
  ) : null;
}

function mockPhoneLayout() {
  const original = window.matchMedia;
  window.matchMedia = ((media: string) => ({
    ...original(media),
    matches: media === "(max-width: 700px)",
  })) as typeof window.matchMedia;
  return () => {
    window.matchMedia = original;
  };
}

function renderShell(
  shellState: CockpitShellState = { kind: "empty" },
  entry = "/-/relay/studio/cockpit",
  sessionProjectId?: string,
) {
  const onPaletteChange = vi.fn();
  const onThemeChange = vi.fn();
  render(
    <MemoryRouter initialEntries={[entry]}>
      <I18nProvider>
        <CockpitShell
          design="standard"
          onDesignChange={vi.fn()}
          palettes={DEFAULT_COCKPIT_APPEARANCE.palettes}
          basePath="/-/relay/studio/"
          catalogData={pageMocks.catalogData as CockpitCatalogData}
          onPaletteChange={onPaletteChange}
          onThemeChange={onThemeChange}
          resolvedTheme="light"
          shellState={shellState}
          sessionProjectId={sessionProjectId}
          theme="auto"
        />
      </I18nProvider>
    </MemoryRouter>,
  );
  return { onPaletteChange, onThemeChange };
}

describe("Cockpit shell", () => {
  it("reveals navigation destinations while global search is open", () => {
    renderShell();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(
      screen.getByRole("heading", { name: "Search sessions and content" }),
    ).toBeTruthy();
    // A navigation shortcut from a result or non-editing control changes the
    // route just like selecting a session in the persistent sidebar.
    fireEvent.keyDown(document.body, { key: "g" });
    fireEvent.keyDown(document.body, { key: "p" });
    expect(
      screen
        .getByRole("link", { name: "Projects" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      screen.queryByRole("heading", { name: "Search sessions and content" }),
    ).toBeNull();
  });

  it("opens a drawer with navigation and sessions from a phone session", () => {
    const restore = mockPhoneLayout();
    try {
      sessionStorage.clear();
      render(
        <MemoryRouter
          initialEntries={["/cockpit/projects/p/sessions/s?keep=1"]}
        >
          <I18nProvider>
            <CockpitShell
              design="standard"
              onDesignChange={vi.fn()}
              palettes={DEFAULT_COCKPIT_APPEARANCE.palettes}
              basePath=""
              catalogData={pageMocks.catalogData as CockpitCatalogData}
              onPaletteChange={vi.fn()}
              onThemeChange={vi.fn()}
              resolvedTheme="light"
              shellState={{ kind: "empty" }}
              theme="auto"
            >
              <DrawerProbe />
            </CockpitShell>
          </I18nProvider>
        </MemoryRouter>,
      );

      expect(screen.queryByRole("complementary")).toBeNull();
      expect(screen.queryByRole("navigation")).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Open drawer" }));

      const drawer = screen.getByRole("dialog", { name: "Cockpit navigation" });
      expect(
        within(drawer).getByRole("region", { name: "Projects and sessions" }),
      ).toBeTruthy();
      expect(
        within(drawer).getByRole("searchbox", { name: "Search all sessions" }),
      ).toBeTruthy();
      fireEvent.click(
        within(drawer).getByRole("link", { name: "Cockpit settings" }),
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      const settings = screen.getByRole("link", { name: "Existing settings" });
      expect(settings.getAttribute("href")).toBe("/settings");
      // An installed phone app has no tabs: the settings stay in the window.
      expect(settings.getAttribute("target")).toBeNull();

      fireEvent.click(settings);
      expect(readCockpitReturn()?.path).toBe("/cockpit?view=settings");
      // Navigating closes the drawer.
      expect(screen.queryByRole("dialog")).toBeNull();
    } finally {
      restore();
      sessionStorage.clear();
    }
  });

  it("renders only the catalog for the active responsive layout", () => {
    renderShell();

    expect(
      screen.getAllByRole("region", { name: "Projects and sessions" }),
    ).toHaveLength(1);
  });

  it("lists each session once on the phone's home canvas", () => {
    const restoreLayout = mockPhoneLayout();
    const session = (id: string, status: string, pinned: boolean) => ({
      key: `local-${id}`,
      id,
      projectId: "atlas",
      title: `Session ${id}`,
      provider: "claude",
      lastActivityAt: "2026-09-24T12:00:00.000Z",
      pinned,
      status,
    });
    const empty = pageMocks.catalogData.catalog;
    pageMocks.catalogData.catalog = {
      sourceKey: "local",
      sessionCount: 4,
      projects: [
        {
          id: "atlas",
          name: "Atlas",
          path: "/work/atlas",
          sessions: [
            session("busy-pin", "active", true),
            session("calm-pin", "complete", true),
            session("busy", "active", false),
            session("calm", "complete", false),
          ],
        },
      ],
    } as never;
    try {
      renderShell();
      expect(
        screen.getByRole("region", { name: "Favorites" }).textContent,
      ).not.toContain("Session busy-pin");
      for (const id of ["busy-pin", "calm-pin", "busy", "calm"])
        expect(screen.getAllByText(`Session ${id}`)).toHaveLength(1);
    } finally {
      pageMocks.catalogData.catalog = empty;
      restoreLayout();
    }
  });

  it("keeps sequential drawer typing and focus through summary updates", async () => {
    const restore = mockPhoneLayout();
    try {
      const tree = (
        <MemoryRouter initialEntries={["/cockpit"]}>
          <I18nProvider>
            <CockpitPage />
          </I18nProvider>
        </MemoryRouter>
      );
      const { rerender } = render(tree);
      const opener = screen.getByRole("button", { name: "Open menu" });
      fireEvent.click(opener);
      const drawer = screen.getByRole("dialog", { name: "Cockpit navigation" });
      const field = within(drawer).getByRole<HTMLInputElement>("searchbox", {
        name: "Search all sessions",
      });
      field.focus();

      let prefix = "";
      for (const key of "Atlas") {
        fireEvent.keyDown(field, { key });
        prefix += key;
        fireEvent.input(field, { target: { value: prefix } });
        pageMocks.search.loadedSessionCount += 40;
        rerender(
          <MemoryRouter initialEntries={["/cockpit"]}>
            <I18nProvider>
              <CockpitPage />
            </I18nProvider>
          </MemoryRouter>,
        );
        expect(within(drawer).getByRole("searchbox")).toBe(field);
        expect(document.activeElement).toBe(field);
        expect(field.value).toBe(prefix);
      }

      fireEvent.keyDown(field, { key: "Escape" });
      expect(field.value).toBe("");
      expect(
        within(drawer).getByRole("link", { name: "Projects" }),
      ).toBeTruthy();
      fireEvent.keyDown(field, { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
      await vi.waitFor(() => expect(document.activeElement).toBe(opener));
    } finally {
      restore();
    }
  });

  it("stays stable when the transport returns a fresh snapshot object", () => {
    pageMocks.getSnapshot.mockClear();
    pageMocks.subscribe.mockClear();

    render(
      <MemoryRouter initialEntries={["/cockpit"]}>
        <I18nProvider>
          <CockpitPage />
        </I18nProvider>
      </MemoryRouter>,
    );

    expect(screen.getByRole("heading", { name: "Cockpit" })).toBeTruthy();
    expect(pageMocks.subscribe).toHaveBeenCalledTimes(1);
    expect(pageMocks.getSnapshot.mock.calls.length).toBeLessThan(20);
  });

  it("renders independent relay navigation and the ready empty state", () => {
    renderShell();

    expect(screen.getByRole("heading", { name: "Cockpit" })).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "All Sessions" }).getAttribute("href"),
    ).toBe("/-/relay/studio/cockpit?view=sessions");
    expect(
      screen.getByRole("link", { name: "Projects" }).getAttribute("href"),
    ).toBe("/-/relay/studio/cockpit?view=projects");
    const quote = screen.getByRole("figure", { name: "Quote" });
    const first = quote.textContent;
    expect(first).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Next quote" }));
    expect(screen.getByRole("figure", { name: "Quote" }).textContent).not.toBe(
      first,
    );
    fireEvent.click(screen.getByRole("link", { name: "Cockpit settings" }));
    const settings = screen.getByRole("link", {
      name: "Existing settings (opens in a new tab)",
    });
    expect(settings.getAttribute("href")).toBe("/-/relay/studio/settings");
    expect(settings.getAttribute("target")).toBe("_blank");
  });

  it("marks the view on screen in the sidebar, also with a project filter", () => {
    renderShell(
      { kind: "empty" },
      "/-/relay/studio/cockpit?view=new&project=p1",
    );
    const aside = screen.getByRole("complementary");
    const sidebar = within(aside).getByRole("navigation");

    expect(
      within(aside)
        .getByRole("link", { name: "New Session" })
        .getAttribute("aria-current"),
    ).toBe("page");
    expect(
      within(sidebar)
        .getByRole("link", { name: "Projects" })
        .getAttribute("aria-current"),
    ).toBeNull();
    expect(
      within(sidebar)
        .getByRole("link", { name: "All Sessions" })
        .getAttribute("aria-current"),
    ).toBeNull();
  });

  it("marks no view on the home canvas", () => {
    renderShell();
    const sidebar = within(screen.getByRole("complementary")).getByRole(
      "navigation",
    );

    for (const name of ["All Sessions", "Projects"]) {
      expect(
        within(sidebar)
          .getByRole("link", { name })
          .getAttribute("aria-current"),
      ).toBeNull();
    }
  });

  it("offers New Session only above the sidebar search on the desktop", () => {
    renderShell();
    const sidebar = screen.getByRole("complementary");
    const links = within(sidebar).getAllByRole("link", { name: "New Session" });
    const search = within(sidebar).getByRole("button", { name: "Search" });

    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/-/relay/studio/cockpit?view=new",
    ]);
    const [top] = links;
    if (!top) throw new Error("top new-session link missing");
    expect(
      top.compareDocumentPosition(search) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      within(screen.getByRole("banner")).queryByRole("link", {
        name: "New Session",
      }),
    ).toBeNull();
  });

  it("keeps the general New Session link in the desktop sidebar while a session is open", () => {
    renderShell(
      { kind: "empty" },
      "/-/relay/studio/cockpit/projects/atlas/sessions/session-1",
      "atlas",
    );
    const sidebar = within(screen.getByRole("complementary"));
    const newSession = sidebar.getByRole("link", { name: "New Session" });
    expect(newSession.getAttribute("href")).toBe(
      "/-/relay/studio/cockpit?view=new",
    );
    fireEvent.click(sidebar.getByRole("link", { name: "Cockpit settings" }));
    expect(sidebar.getByRole("link", { name: "New Session" })).toBe(newSession);
  });

  it("shows no machine switch unless the deployment names another Cockpit", async () => {
    renderShell();
    await Promise.resolve();

    expect(
      screen.queryByRole("link", { name: /Switch to the Cockpit/ }),
    ).toBeNull();
  });

  it("switches to the other machine's Cockpit from the sidebar top", async () => {
    stubCockpitPeer();
    renderPage();

    const sidebar = screen.getByRole("complementary");
    const peer = await within(sidebar).findByRole("link", {
      name: "Switch to the Cockpit on aihub",
    });
    expect(peer.getAttribute("href")).toBe(
      "https://aihub.example.ts.net:3400/cockpit",
    );
    expect(peer.querySelector("img")?.getAttribute("src")).toBe(
      "/cockpit-peer-icon.png",
    );
  });

  it.each(["desktop", "phone"] as const)(
    "offers each navigation destination once on %s",
    async (layout) => {
      const phone = layout === "phone";
      const restore = phone ? mockPhoneLayout() : () => {};
      try {
        stubCockpitPeer();
        renderPage();
        if (phone) {
          const header = screen.getByRole("banner");
          expect(
            within(header).getAllByRole("link", { name: "New Session" }),
          ).toHaveLength(1);
          expect(screen.queryByRole("complementary")).toBeNull();
          expect(screen.queryByRole("navigation")).toBeNull();
          fireEvent.click(
            within(header).getByRole("button", { name: "Open menu" }),
          );
          expect(header.closest("section")?.hasAttribute("inert")).toBe(true);
        }
        const navigation = phone
          ? screen.getByRole("dialog", { name: "Cockpit navigation" })
          : screen.getByRole("complementary", { name: "Cockpit navigation" });

        const inside = within(navigation);
        for (const name of ["New Session", "All Sessions", "Projects"]) {
          expect(inside.getAllByRole("link", { name })).toHaveLength(1);
        }
        expect(
          await inside.findAllByRole("link", {
            name: "Switch to the Cockpit on aihub",
          }),
        ).toHaveLength(1);
        expect(
          phone
            ? inside.getAllByRole("searchbox", { name: "Search all sessions" })
            : inside.getAllByRole("button", { name: "Search" }),
        ).toHaveLength(1);

        fireEvent.click(inside.getByRole("link", { name: "Cockpit settings" }));
        const page = within(
          screen.getByRole("region", { name: "Cockpit settings" }),
        );
        expect(
          page.getAllByRole("link", { name: /^Existing settings/ }),
        ).toHaveLength(1);
        expect(page.getAllByRole("link", { name: "Hidden" })).toHaveLength(1);
        expect(page.getAllByRole("button", { name: "Shortcuts" })).toHaveLength(
          1,
        );
        expect(
          page.getAllByRole("radiogroup", { name: "Appearance" }),
        ).toHaveLength(1);

        if (phone) {
          expect(screen.queryByRole("dialog")).toBeNull();
          const shortcuts = page.getByRole("button", { name: "Shortcuts" });
          fireEvent.click(shortcuts);
          const help = screen.getByRole("dialog", {
            name: "Keyboard shortcuts",
          });
          fireEvent.keyDown(help, { key: "Escape" });
          expect(screen.queryByRole("dialog")).toBeNull();
          expect(document.activeElement).toBe(shortcuts);
        }
      } finally {
        restore();
      }
    },
  );

  it("loads the German Cockpit copy instead of falling back to English", async () => {
    localStorage.setItem(UI_KEYS.locale, "de");
    renderShell();

    expect(await screen.findByText("Nächstes Zitat")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Suchen" })).toBeTruthy();
    // Connected is a dot that names its state only to assistive tech.
    expect(screen.getByRole("img", { name: "Verbunden" })).toBeTruthy();
    expect(screen.queryByText("Verbunden")).toBeNull();
    fireEvent.click(
      screen.getByRole("link", { name: "Cockpit-Einstellungen" }),
    );
    expect(
      (await screen.findAllByText("Farbschema hell")).length,
    ).toBeGreaterThan(0);
  });

  it("applies separate saved palettes to the document and clears them on exit", () => {
    localStorage.setItem(
      COCKPIT_APPEARANCE_STORAGE_KEY,
      JSON.stringify({ version: 1, theme: "light", accent: "coral" }),
    );
    const mountCockpit = () =>
      render(
        <MemoryRouter initialEntries={["/cockpit"]}>
          <I18nProvider>
            <CockpitPage />
          </I18nProvider>
        </MemoryRouter>,
      );
    const html = document.documentElement;
    const { unmount } = mountCockpit();
    expect(html.dataset.cockpitDesign).toBe("standard");
    expect(html.dataset.pcTheme).toBe("light");
    expect(html.dataset.pcPalette).toBe("nordic_blue");

    fireEvent.click(screen.getByRole("link", { name: "Cockpit settings" }));
    fireEvent.click(screen.getByRole("radio", { name: "Studio" }));
    expect(html.dataset.cockpitDesign).toBe("studio");
    // Icon-only navigation retains the same accessible names and destinations.
    expect(screen.getByRole("button", { name: "Search" }).title).toBe("Search");
    expect(
      screen.getByRole("link", { name: "All Sessions" }).getAttribute("href"),
    ).toBe("/cockpit?view=sessions");
    const [light] = screen.getAllByRole("group", {
      name: "Colour scheme, light",
    });
    const [dark] = screen.getAllByRole("group", {
      name: "Colour scheme, dark",
    });
    if (!light || !dark) throw new Error("Missing palette controls");
    const forest = within(light).getByRole("button", { name: "Forest Sage" });
    const plum = within(dark).getByRole("button", { name: "Plum Dusk" });
    fireEvent.click(plum);
    expect(html.dataset.pcPalette).toBe("nordic_blue");
    fireEvent.click(forest);
    expect(html.dataset.pcPalette).toBe("forest_sage");
    expect(forest.getAttribute("aria-pressed")).toBe("true");
    expect(plum.getAttribute("aria-pressed")).toBe("true");

    const [darkTheme] = screen.getAllByRole("radio", { name: "Dark" });
    if (!darkTheme) throw new Error("Missing dark theme control");
    fireEvent.click(darkTheme);
    expect(html.dataset.pcTheme).toBe("dark");
    expect(html.dataset.pcPalette).toBe("plum_dusk");
    // Shared code, diff and provider colours follow the Cockpit's own mode.
    expect(document.querySelector("main")?.getAttribute("data-theme")).toBe(
      "dark",
    );

    unmount();
    expect(html.hasAttribute("data-pc-theme")).toBe(false);
    expect(html.hasAttribute("data-cockpit-design")).toBe(false);
    expect(html.hasAttribute("data-pc-palette")).toBe(false);

    mountCockpit();
    expect(html.dataset.pcTheme).toBe("dark");
    expect(html.dataset.pcPalette).toBe("plum_dusk");
    fireEvent.click(screen.getByRole("link", { name: "Cockpit settings" }));
    expect(html.dataset.cockpitDesign).toBe("studio");
    fireEvent.click(screen.getByRole("radio", { name: "Standard" }));
    expect(html.dataset.cockpitDesign).toBe("standard");
    const [lightTheme] = screen.getAllByRole("radio", { name: "Light" });
    if (!lightTheme) throw new Error("Missing light theme control");
    fireEvent.click(lightTheme);
    expect(html.dataset.pcPalette).toBe("forest_sage");
  });

  it("keeps appearance controls out of the desktop sidebar", () => {
    renderShell();

    expect(screen.queryByRole("radiogroup", { name: "Appearance" })).toBeNull();
    expect(
      screen
        .getByRole("link", { name: "Cockpit settings" })
        .getAttribute("href"),
    ).toBe("/-/relay/studio/cockpit?view=settings");
  });

  it("makes the Cockpit surface inert while shortcut help is modal", () => {
    renderShell();
    const root = screen.getByRole("main");
    const sidebar = root.querySelector("aside");
    const workspace = Array.from(root.children).find(
      (child) => child.tagName === "SECTION",
    );
    if (!sidebar || !workspace) throw new Error("Cockpit surface missing");
    fireEvent.click(screen.getByRole("link", { name: "Cockpit settings" }));
    const trigger = screen.getByRole("button", { name: "Shortcuts" });
    fireEvent.click(trigger);

    expect(sidebar.hasAttribute("inert")).toBe(true);
    expect(workspace.hasAttribute("inert")).toBe(true);
    const dialog = screen.getByRole("dialog");
    const close = screen
      .getAllByRole("button", { name: "Close" })
      .find((button) => dialog.contains(button));
    if (!close) throw new Error("shortcut close button missing");
    fireEvent.click(close);
    expect(sidebar.hasAttribute("inert")).toBe(false);
    expect(workspace.hasAttribute("inert")).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it("returns shortcut-help focus to its keyboard origin", () => {
    renderShell();
    const origin = screen.getAllByRole("link", { name: "New Session" }).at(-1);
    if (!origin) throw new Error("new-session focus origin missing");
    origin.focus();

    fireEvent.keyDown(origin, { key: "?" });
    const dialog = screen.getByRole("dialog");
    const close = screen
      .getAllByRole("button", { name: "Close" })
      .find((button) => dialog.contains(button));
    if (!close) throw new Error("shortcut close button missing");
    expect(document.activeElement).toBe(close);

    fireEvent.keyDown(close, { key: "Escape" });

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(origin);
  });

  it("returns search focus to its keyboard origin", () => {
    renderShell();
    const origin = screen.getAllByRole("link", { name: "New Session" }).at(-1);
    if (!origin) throw new Error("new-session focus origin missing");
    origin.focus();

    fireEvent.keyDown(origin, { key: "/" });
    const search = screen.getByRole("searchbox", {
      name: "Search all sessions",
    });
    expect(document.activeElement).toBe(search);

    fireEvent.keyDown(search, { key: "Escape" });

    expect(
      screen.queryByRole("searchbox", { name: "Search all sessions" }),
    ).toBeNull();
    expect(document.activeElement).toBe(origin);
  });

  it("keeps focus on deliberate navigation away from search", () => {
    renderShell();
    fireEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(
      screen.getByRole("searchbox", { name: "Search all sessions" }),
    ).toBeTruthy();
    const projects = screen.getByRole("link", { name: "Projects" });
    projects.focus();

    fireEvent.click(projects);

    expect(
      screen.queryByRole("searchbox", { name: "Search all sessions" }),
    ).toBeNull();
    expect(document.activeElement).toBe(projects);
  });

  it.each([
    ["loading", "Preparing your workspace", "status"],
    ["offline", "This source is offline", "status"],
    ["error", "The connection needs attention", "alert"],
  ] as const)(
    "renders the %s state with %s in an accessible %s",
    (kind, title, role) => {
      renderShell({ kind });
      expect(screen.getByRole(role).textContent?.includes(title)).toBe(true);
    },
  );
});
