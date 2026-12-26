import { useEffect, useRef, type RefObject } from "react";
import { useNavigate } from "react-router-dom";
import type { CockpitNavigation } from "./core/navigation";
import { resolveCockpitShortcut } from "./core/shortcuts";

const NAVIGATION_PREFIX_TIMEOUT_MS = 1_200;

export interface CockpitShortcutOptions {
  /** The phone session drawer is a modal: Escape closes it, nothing else. */
  drawerOpen: boolean;
  navigation: CockpitNavigation;
  newSessionHref?: string;
  onCloseDrawer: () => void;
  onCloseHelp: () => void;
  onCloseSearch: () => void;
  onOpenHelp: (focusOrigin: HTMLElement | null) => void;
  onOpenSearch: (focusOrigin: HTMLElement | null) => void;
  rootRef: RefObject<HTMLElement | null>;
  searchOpen: boolean;
  shortcutsOpen: boolean;
}

export function useCockpitShortcuts({
  drawerOpen,
  navigation,
  newSessionHref = navigation.newSession,
  onCloseDrawer,
  onCloseHelp,
  onCloseSearch,
  onOpenHelp,
  onOpenSearch,
  rootRef,
  searchOpen,
  shortcutsOpen,
}: CockpitShortcutOptions): void {
  const navigate = useNavigate();
  const navigationPrefixRef = useRef(false);
  const navigationTimerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    const clearNavigationPrefix = () => {
      navigationPrefixRef.current = false;
      if (navigationTimerRef.current !== undefined) {
        window.clearTimeout(navigationTimerRef.current);
        navigationTimerRef.current = undefined;
      }
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      // Escape in the open drawer must not reach the stop shortcut: it
      // stopped a running session behind the drawer (Astra review).
      if (drawerOpen) {
        if (event.key === "Escape") {
          event.preventDefault();
          onCloseDrawer();
        }
        return;
      }
      if (event.key === "Escape" && shortcutsOpen) {
        event.preventDefault();
        onCloseHelp();
        return;
      }
      if (shortcutsOpen) return;
      if (event.key === "Escape" && searchOpen) {
        event.preventDefault();
        onCloseSearch();
        return;
      }

      // While a menu or modal dialog is open it owns the keys (type-to-select), also when
      // focus is still on the button that opened it; an unmatched letter
      // must not fall through to "N" and replace a drafted new session.
      if (
        document.querySelector(
          '[role="menu"], [role="dialog"][data-popover-layer], dialog[open]',
        )
      ) {
        return;
      }

      const action = resolveCockpitShortcut(event, navigationPrefixRef.current);
      if (action !== "navigation-prefix") clearNavigationPrefix();
      if (!action) return;

      if (action === "navigation-prefix") {
        event.preventDefault();
        clearNavigationPrefix();
        navigationPrefixRef.current = true;
        navigationTimerRef.current = window.setTimeout(
          clearNavigationPrefix,
          NAVIGATION_PREFIX_TIMEOUT_MS,
        );
        return;
      }

      if (action === "stop") {
        const stop = rootRef.current?.querySelector<HTMLButtonElement>(
          '[data-cockpit-shortcut="stop"]:not(:disabled), ' +
            'button[aria-keyshortcuts~="Escape"]:not(:disabled)',
        );
        if (!stop) return;
        event.preventDefault();
        stop.click();
        return;
      }

      if (action === "composer") {
        const composer = rootRef.current?.querySelector<HTMLTextAreaElement>(
          '[data-cockpit-shortcut="composer"]',
        );
        if (!composer) return;
        event.preventDefault();
        composer.focus({ preventScroll: true });
        return;
      }

      event.preventDefault();
      const activeElement = document.activeElement;
      const focusOrigin =
        activeElement instanceof HTMLElement && activeElement !== document.body
          ? activeElement
          : null;
      if (action === "help") onOpenHelp(focusOrigin);
      if (action === "search") onOpenSearch(focusOrigin);
      if (action === "new-session") void navigate(newSessionHref);
      if (action === "sessions") void navigate(navigation.sessions);
      if (action === "projects") void navigate(navigation.projects);
    };

    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      clearNavigationPrefix();
    };
  }, [
    drawerOpen,
    navigate,
    navigation,
    newSessionHref,
    onCloseDrawer,
    onCloseHelp,
    onCloseSearch,
    onOpenHelp,
    onOpenSearch,
    rootRef,
    searchOpen,
    shortcutsOpen,
  ]);
}
