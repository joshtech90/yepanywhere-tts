import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useMemo, useRef } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, useLocation } from "react-router-dom";
import { createCockpitNavigation } from "./core/navigation";
import { useCockpitShortcuts } from "./useCockpitShortcuts";

function Fixture({
  drawerOpen = false,
  onCloseDrawer = vi.fn(),
  onHelp,
  onLocalEscape = vi.fn(),
  onSearch,
  onStop,
}: {
  drawerOpen?: boolean;
  onCloseDrawer?: () => void;
  onHelp: () => void;
  onLocalEscape?: () => void;
  onSearch: () => void;
  onStop: () => void;
}) {
  const location = useLocation();
  const rootRef = useRef<HTMLElement>(null);
  const navigation = useMemo(() => createCockpitNavigation(""), []);
  useCockpitShortcuts({
    drawerOpen,
    navigation,
    onCloseDrawer,
    onCloseHelp: vi.fn(),
    onCloseSearch: vi.fn(),
    onOpenHelp: onHelp,
    onOpenSearch: onSearch,
    rootRef,
    searchOpen: false,
    shortcutsOpen: false,
  });
  return (
    <main ref={rootRef}>
      <output aria-label="location">
        {location.pathname + location.search}
      </output>
      <textarea data-cockpit-shortcut="composer" aria-label="Composer" />
      <div role="radiogroup" aria-label="Provider">
        <button type="button" role="radio" aria-checked="true">
          Claude
        </button>
      </div>
      <button data-cockpit-shortcut="stop" onClick={onStop} type="button">
        Stop
      </button>
      <button
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          onLocalEscape();
        }}
        type="button"
      >
        Local action
      </button>
    </main>
  );
}

afterEach(cleanup);

describe("useCockpitShortcuts", () => {
  it("lets Escape close the open drawer and never stop the session", () => {
    const onCloseDrawer = vi.fn();
    const onSearch = vi.fn();
    const onStop = vi.fn();
    render(
      <MemoryRouter initialEntries={["/cockpit"]}>
        <Fixture
          drawerOpen
          onCloseDrawer={onCloseDrawer}
          onHelp={vi.fn()}
          onSearch={onSearch}
          onStop={onStop}
        />
      </MemoryRouter>,
    );

    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.keyDown(document, { key: "/" });
    expect(onCloseDrawer).toHaveBeenCalledTimes(1);
    expect(onStop).not.toHaveBeenCalled();
    expect(onSearch).not.toHaveBeenCalled();
  });

  it("runs global actions, the navigation chord, composer focus, and stop", () => {
    const onHelp = vi.fn();
    const onSearch = vi.fn();
    const onStop = vi.fn();
    render(
      <MemoryRouter initialEntries={["/cockpit"]}>
        <Fixture onHelp={onHelp} onSearch={onSearch} onStop={onStop} />
      </MemoryRouter>,
    );

    fireEvent.keyDown(document, { key: "/" });
    fireEvent.keyDown(document, { key: "?" });
    fireEvent.keyDown(document, { key: "g" });
    fireEvent.keyDown(document, { key: "p" });
    expect(onSearch).toHaveBeenCalledTimes(1);
    expect(onHelp).toHaveBeenCalledTimes(1);
    expect(screen.getByLabelText("location").textContent?.trim()).toBe(
      "/cockpit?view=projects",
    );

    fireEvent.keyDown(document, { key: "r" });
    expect(document.activeElement).toBe(screen.getByRole("textbox"));
    fireEvent.keyDown(screen.getByRole("textbox"), { key: "Escape" });
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  it("leaves letters to an open menu, also with focus on its button", () => {
    render(
      <MemoryRouter initialEntries={["/cockpit?view=new&project=p1"]}>
        <Fixture onHelp={vi.fn()} onSearch={vi.fn()} onStop={vi.fn()} />
      </MemoryRouter>,
    );
    // Menus render in a portal while open; focus may stay on the trigger.
    const menu = document.createElement("div");
    menu.setAttribute("role", "menu");
    document.body.append(menu);
    try {
      fireEvent.keyDown(document, { key: "n" });
      // A drafted new session in a project must not be replaced.
      expect(screen.getByLabelText("location").textContent).toBe(
        "/cockpit?view=new&project=p1",
      );
    } finally {
      menu.remove();
    }
    fireEvent.keyDown(document, { key: "n" });
    expect(screen.getByLabelText("location").textContent).toBe(
      "/cockpit?view=new",
    );
  });

  it("leaves letters and Escape to an open modal dialog", () => {
    const onStop = vi.fn();
    render(
      <MemoryRouter initialEntries={["/cockpit?view=projects"]}>
        <Fixture onHelp={vi.fn()} onSearch={vi.fn()} onStop={onStop} />
      </MemoryRouter>,
    );
    const dialog = document.createElement("dialog");
    dialog.setAttribute("open", "");
    document.body.append(dialog);
    try {
      fireEvent.keyDown(document, { key: "n" });
      fireEvent.keyDown(document, { key: "Escape" });
      expect(onStop).not.toHaveBeenCalled();
      expect(screen.getByLabelText("location").textContent).toBe(
        "/cockpit?view=projects",
      );
    } finally {
      dialog.remove();
    }
  });

  it("leaves letter and slash keys in text and segmented fields", () => {
    const onSearch = vi.fn();
    render(
      <MemoryRouter>
        <Fixture onHelp={vi.fn()} onSearch={onSearch} onStop={vi.fn()} />
      </MemoryRouter>,
    );
    const composer = screen.getByRole("textbox");
    composer.focus();
    fireEvent.keyDown(composer, { key: "n" });
    fireEvent.keyDown(composer, { key: "/" });
    const provider = screen.getByRole("radio", { name: "Claude" });
    provider.focus();
    fireEvent.keyDown(provider, { key: "n" });
    fireEvent.keyDown(provider, { key: "/" });
    expect(onSearch).not.toHaveBeenCalled();
    expect(screen.getByLabelText("location").textContent).toBe("/");
  });

  it("passes the focused keyboard origin to overlays", () => {
    const onHelp = vi.fn();
    const onSearch = vi.fn();
    render(
      <MemoryRouter>
        <Fixture onHelp={onHelp} onSearch={onSearch} onStop={vi.fn()} />
      </MemoryRouter>,
    );
    const stop = screen.getByRole("button", { name: "Stop" });
    stop.focus();

    fireEvent.keyDown(stop, { key: "?" });
    fireEvent.keyDown(stop, { key: "/" });

    expect(onHelp).toHaveBeenCalledWith(stop);
    expect(onSearch).toHaveBeenCalledWith(stop);
  });

  it("leaves handled Escape keys inside local action cards", () => {
    const onLocalEscape = vi.fn();
    const onStop = vi.fn();
    render(
      <MemoryRouter>
        <Fixture
          onHelp={vi.fn()}
          onLocalEscape={onLocalEscape}
          onSearch={vi.fn()}
          onStop={onStop}
        />
      </MemoryRouter>,
    );

    fireEvent.keyDown(screen.getByRole("button", { name: "Local action" }), {
      key: "Escape",
    });

    expect(onLocalEscape).toHaveBeenCalledTimes(1);
    expect(onStop).not.toHaveBeenCalled();
  });
});
