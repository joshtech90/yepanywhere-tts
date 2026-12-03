import "../../test/cockpitActWarnings";
import "../../test/pointerEventShim";
import type { CockpitProjectFavorite } from "@yep-anywhere/shared";
import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
} from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import {
  CockpitProjectFavorites,
  type CockpitProjectFavoritesController,
  useCockpitProjectFavoriteMenu,
  useCockpitProjectFavorites,
} from "./CockpitProjectFavorites";

const server = vi.hoisted(() => ({
  favorites: [] as CockpitProjectFavorite[],
  reads: [] as Array<() => void>,
}));

vi.mock("../api/client", () => ({
  api: {
    // Each read waits until the test releases it, so two saves can overlap.
    getServerSettings: () =>
      new Promise((resolve) => {
        server.reads.push(() =>
          resolve({ settings: { cockpitProjectFavorites: server.favorites } }),
        );
      }),
  },
}));

vi.mock("../hooks/useServerSettings", () => ({
  useServerSettings: () => ({
    settings: { cockpitProjectFavorites: server.favorites },
    updateSetting: async (_key: string, value: CockpitProjectFavorite[]) => {
      server.favorites = value;
    },
  }),
}));

afterEach(cleanup);

const FAVORITES: CockpitProjectFavorite[] = [
  { path: "/Users/j/Projects/Smartzone OS", label: "SZ OS" },
  { path: "/Users/j/Projects/China Autos", label: "China Autos" },
];

function controller(
  favorites: CockpitProjectFavorite[] = FAVORITES,
): CockpitProjectFavoritesController {
  return {
    favorites,
    ready: true,
    save: vi.fn(async () => true),
    saving: false,
    failed: false,
  };
}

function Harness({
  favorites,
  currentPath = null,
  onChoose = vi.fn(),
}: {
  favorites: CockpitProjectFavoritesController;
  currentPath?: string | null;
  onChoose?: (favorite: CockpitProjectFavorite) => void;
}) {
  const menu = useCockpitProjectFavoriteMenu(favorites);
  return (
    <>
      <CockpitProjectFavorites
        controller={favorites}
        currentPath={currentPath}
        onChoose={onChoose}
        onOpenMenu={menu.open}
      />
      {menu.element}
    </>
  );
}

function renderHarness(props: Parameters<typeof Harness>[0]) {
  return render(
    <I18nProvider>
      <Harness {...props} />
    </I18nProvider>,
  );
}

describe("Cockpit project favourites", () => {
  it("picks a folder with one click and marks the current one", () => {
    const onChoose = vi.fn();
    renderHarness({
      favorites: controller(),
      currentPath: "/Users/j/Projects/China Autos/",
      onChoose,
    });

    const autos = screen.getByRole("button", { name: "China Autos" });
    expect(autos.getAttribute("aria-pressed")).toBe("true");
    expect(
      screen
        .getByRole("button", { name: "SZ OS" })
        .getAttribute("aria-pressed"),
    ).toBe("false");

    fireEvent.click(screen.getByRole("button", { name: "SZ OS" }));
    expect(onChoose).toHaveBeenCalledWith(FAVORITES[0]);
  });

  it("shows nothing while there are no favourites", () => {
    renderHarness({ favorites: controller([]) });
    expect(screen.queryAllByRole("button")).toHaveLength(0);
    expect(screen.queryByRole("group")).toBeNull();
  });

  it("renames and removes a favourite from its context menu", async () => {
    const favorites = controller();
    renderHarness({ favorites });

    fireEvent.contextMenu(screen.getByRole("button", { name: "SZ OS" }), {
      clientX: 30,
      clientY: 40,
    });
    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent),
    ).toEqual([
      "Move earlier",
      "Move later",
      "Rename",
      "Remove from favorites",
    ]);
    // The first favourite cannot move further forward.
    expect(
      screen
        .getByRole("menuitem", { name: "Move earlier" })
        .getAttribute("aria-disabled"),
    ).toBe("true");

    fireEvent.click(screen.getByRole("menuitem", { name: "Rename" }));
    const input = screen.getByRole("textbox", { name: "Favorite name" });
    fireEvent.change(input, { target: { value: "Smartzone" } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await vi.waitFor(() => expect(favorites.save).toHaveBeenCalledTimes(1));
    // The change applies to the server's list, including a favourite the
    // other device added meanwhile.
    const added = { path: "/Users/j/Projects/New", label: "New" };
    const rename = vi.mocked(favorites.save).mock.calls[0]?.[0];
    expect(rename?.([...FAVORITES, added])).toEqual([
      { ...FAVORITES[0], label: "Smartzone" },
      FAVORITES[1],
      added,
    ]);

    fireEvent.contextMenu(screen.getByRole("button", { name: "China Autos" }), {
      clientX: 30,
      clientY: 40,
    });
    fireEvent.click(
      screen.getByRole("menuitem", { name: "Remove from favorites" }),
    );
    await vi.waitFor(() => expect(favorites.save).toHaveBeenCalledTimes(2));
    const remove = vi.mocked(favorites.save).mock.calls[1]?.[0];
    expect(remove?.(FAVORITES)).toEqual([FAVORITES[0]]);
  });

  it("saves changes one after another, so none overwrites the other", async () => {
    server.favorites = [...FAVORITES];
    server.reads = [];
    // Two form instances, as when "Neue Sitzung" is reopened mid-save.
    const { result, unmount } = renderHook(() => useCockpitProjectFavorites());
    const reopened = renderHook(() => useCockpitProjectFavorites());
    const added = { path: "/Users/j/Projects/New", label: "New" };
    let first: Promise<boolean> | undefined;
    let second: Promise<boolean> | undefined;
    act(() => {
      first = result.current.save((current) => [...current, added]);
    });
    unmount();
    act(() => {
      second = reopened.result.current.save((current) =>
        [...current].reverse(),
      );
    });
    // The second change has not read the list while the first is pending.
    await vi.waitFor(() => expect(server.reads).toHaveLength(1));
    await act(async () => {
      server.reads.shift()?.();
      await first;
    });
    await vi.waitFor(() => expect(server.reads).toHaveLength(1));
    await act(async () => {
      server.reads.shift()?.();
      await second;
    });
    expect(server.favorites).toEqual([added, FAVORITES[1], FAVORITES[0]]);
    expect(reopened.result.current.saving).toBe(false);
  });

  it("moves a favourite one place through its context menu", async () => {
    const favorites = controller();
    renderHarness({ favorites });

    fireEvent.contextMenu(screen.getByRole("button", { name: "China Autos" }), {
      clientX: 30,
      clientY: 40,
    });
    expect(
      screen
        .getByRole("menuitem", { name: "Move later" })
        .getAttribute("aria-disabled"),
    ).toBe("true");
    fireEvent.click(screen.getByRole("menuitem", { name: "Move earlier" }));
    await vi.waitFor(() => expect(favorites.save).toHaveBeenCalledTimes(1));
    // Applied to the server's list: a favourite the other device added at
    // the front meanwhile stays first.
    const added = { path: "/Users/j/Projects/New", label: "New" };
    const move = vi.mocked(favorites.save).mock.calls[0]?.[0];
    expect(move?.([added, ...FAVORITES])).toEqual([
      added,
      FAVORITES[1],
      FAVORITES[0],
    ]);
    // The other device already put China Autos first: "earlier" keeps it
    // there instead of moving it behind its formerly shown neighbour.
    const swapped = [...FAVORITES].reverse();
    expect(move?.(swapped)).toEqual(swapped);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("drags with a mouse only and clears the drop mark on leaving", () => {
    const matchMedia = window.matchMedia;
    window.matchMedia = ((query: string) => ({
      matches: query === "(any-pointer: fine)",
    })) as unknown as typeof window.matchMedia;
    try {
      const favorites = controller();
      renderHarness({ favorites });
      const szOs = screen.getByRole("button", { name: "SZ OS" });
      const autos = screen.getByRole("button", { name: "China Autos" });
      const transfer = () => {
        const data = new Map<string, string>();
        return {
          effectAllowed: "",
          dropEffect: "",
          get types() {
            return [...data.keys()];
          },
          setData: (type: string, value: string) => data.set(type, value),
          getData: (type: string) => data.get(type) ?? "",
        };
      };

      // A touch long press opens the menu; it never starts a drag.
      fireEvent.pointerDown(autos, { pointerType: "touch" });
      const touchDrag = transfer();
      const started = fireEvent.dragStart(autos, { dataTransfer: touchDrag });
      expect(started).toBe(false);
      expect(touchDrag.types).toEqual([]);
      fireEvent.pointerUp(autos, { pointerType: "touch" });

      fireEvent.pointerDown(autos, { pointerType: "mouse" });
      const mouseDrag = transfer();
      fireEvent.dragStart(autos, { dataTransfer: mouseDrag });
      fireEvent.dragOver(szOs, { dataTransfer: mouseDrag });
      const slot = (button: HTMLElement) => button.parentElement;
      expect(slot(szOs)?.hasAttribute("data-drop-target")).toBe(true);
      fireEvent.dragLeave(szOs, {
        dataTransfer: mouseDrag,
        relatedTarget: document.body,
      });
      expect(slot(szOs)?.hasAttribute("data-drop-target")).toBe(false);

      fireEvent.dragOver(szOs, { dataTransfer: mouseDrag });
      fireEvent.drop(szOs, { dataTransfer: mouseDrag });
      expect(favorites.save).toHaveBeenCalledTimes(1);
      const drop = vi.mocked(favorites.save).mock.calls[0]?.[0];
      expect(drop?.(FAVORITES)).toEqual([FAVORITES[1], FAVORITES[0]]);
    } finally {
      window.matchMedia = matchMedia;
    }
  });
});
