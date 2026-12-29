import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import {
  Link,
  useLocation,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { useCurrentSourceRuntime } from "../contexts/SourceRuntimeContext";
import { useRemoteBasePath } from "../hooks/useRemoteBasePath";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useI18n } from "../i18n";
import type { CockpitAppearanceControlsProps } from "./CockpitAppearanceControls";
import { CockpitCatalog } from "./CockpitCatalog";
import { CockpitCodexUpdateNotice } from "./CockpitCodexUpdateNotice";
import { CockpitHostSwitch, useCockpitPeerConfig } from "./CockpitHostSwitch";
import type { CockpitPeer } from "./core/peer";
import {
  CockpitHiddenView,
  CockpitProjectsView,
  CockpitSessionsView,
} from "./CockpitListViews";
import {
  CockpitDrawerOpenerProvider,
  CockpitMobileDrawer,
} from "./CockpitMobileDrawer";
import { CockpitMobileHeader } from "./CockpitMobileHeader";
import { CockpitNavigation } from "./CockpitNavigation";
import { CockpitHomeNow } from "./CockpitNow";
import { PcIcon } from "./pocketclot/PcIcon";
import { CockpitNewSession } from "./CockpitNewSession";
import { CockpitQuote } from "./CockpitQuote";
import { Spinner } from "../components/ui/Spinner";
import themeStyles from "./CockpitTheme.module.css";
import pcTokens from "./pocketclot/tokens.module.css";
import statusStyles from "./CockpitConnectionStatus.module.css";
import styles from "./CockpitPage.module.css";
import stateStyles from "./CockpitPageState.module.css";
import { CockpitSearchPanel } from "./CockpitSearchPanel";
import { CockpitSessionDetail } from "./CockpitSessionDetail";
import { CockpitSettings } from "./CockpitSettings";
import { CockpitShortcutDialog } from "./CockpitShortcutHelp";
import type { CockpitResolvedTheme } from "./core/appearance";
import {
  type CockpitFavoriteSession,
  markCockpitSessionWorkingElsewhere,
} from "./core/catalogSections";
import {
  cockpitNowSessionKeys,
  createCockpitNow,
  nextCockpitSession,
} from "./core/now";
import {
  clearCockpitReturn,
  createCockpitNavigation,
  rememberCockpitReturn,
} from "./core/navigation";
import {
  deriveCockpitShellState,
  type CockpitShellState,
} from "./core/shellState";
import { useCockpitAppearance } from "./useCockpitAppearance";
import { useCockpitNowPreviews } from "./useCockpitNowPreviews";
import { useCockpitReadOnOpen } from "./useCockpitReadOnOpen";
import {
  useCockpitCatalog,
  type CockpitCatalogData,
} from "./useCockpitCatalog";
import { useCockpitShortcuts } from "./useCockpitShortcuts";
import { useCockpitSidebarWidth } from "./useCockpitSidebarWidth";
import resizeStyles from "./CockpitSidebarResizeHandle.module.css";
import { useCockpitViewportGeometry } from "./useCockpitViewportGeometry";

function StateIcon({ kind }: { kind: CockpitShellState["kind"] }) {
  if (kind === "loading") {
    return <Spinner className={stateStyles.loadingSpinner} />;
  }
  if (kind === "offline") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 8.5a12 12 0 0 1 16 0M7 12a7.6 7.6 0 0 1 10 0M10.2 15.4a3 3 0 0 1 3.6 0M4 4l16 16" />
      </svg>
    );
  }
  if (kind === "error") {
    return (
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M12 4 21 20H3L12 4Z" />
        <path d="M12 9v5M12 17.2v.1" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 3.5h10v3H7zM5 6.5h14v14H5zM8.5 10.5h7M8.5 14h7M8.5 17.5h4" />
    </svg>
  );
}

interface CockpitShellProps extends CockpitAppearanceControlsProps {
  basePath: string;
  catalogData: CockpitCatalogData;
  children?: ReactNode;
  /** Which kind of page the children are; each replaces the home canvas. */
  detailView?: "session" | "new" | "list";
  sessionProjectId?: string;
  notice?: ReactNode;
  peer?: CockpitPeer | null;
  resolvedTheme: CockpitResolvedTheme;
  shellState: CockpitShellState;
}

export function CockpitShell({
  design,
  onDesignChange,
  palettes,
  basePath,
  catalogData,
  children,
  detailView = "session",
  sessionProjectId,
  notice,
  peer,
  onPaletteChange,
  onThemeChange,
  resolvedTheme,
  shellState,
  theme,
}: CockpitShellProps) {
  const { locale, t } = useI18n();
  const palette = palettes[resolvedTheme];
  useLayoutEffect(() => {
    const html = document.documentElement;
    html.dataset.cockpitDesign = design;
    html.dataset.pcTheme = resolvedTheme;
    html.dataset.pcPalette = palette;
    return () => {
      delete html.dataset.cockpitDesign;
      delete html.dataset.pcTheme;
      delete html.dataset.pcPalette;
    };
  }, [design, resolvedTheme, palette]);

  const [searchOpen, setSearchOpen] = useState(false);
  const [searchFocusRequested, setSearchFocusRequested] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const rootRef = useRef<HTMLElement>(null);
  const searchTriggerRef = useRef<HTMLButtonElement>(null);
  const searchFocusReturnRef = useRef<HTMLElement | null>(null);
  const searchWasOpenRef = useRef(false);
  const footerRef = useRef<HTMLAnchorElement>(null);
  const drawerTriggerRef = useRef<HTMLElement>(null);
  const shortcutFocusReturnRef = useRef<HTMLElement | null>(null);
  const navigation = useMemo(
    () => createCockpitNavigation(basePath),
    [basePath],
  );
  const viewport = useCockpitViewportGeometry();
  const mobileLayout = useMediaQuery("(max-width: 700px)");
  const location = useLocation();
  // Back in the Cockpit, a way back offered by the settings is spent.
  useEffect(() => clearCockpitReturn(), []);
  const openDrawer = useCallback(() => {
    drawerTriggerRef.current =
      rootRef.current?.querySelector<HTMLElement>(
        "[data-cockpit-drawer-opener]",
      ) ?? null;
    setDrawerOpen(true);
  }, []);
  const closeDrawer = useCallback(() => setDrawerOpen(false), []);
  const sidebarWidth = useCockpitSidebarWidth(
    !mobileLayout,
    t("cockpitSidebarResize"),
  );
  const openSearch = useCallback(
    (focusInput: boolean, focusOrigin: HTMLElement | null) => {
      // Without a visible origin the close effect picks the target: the
      // session's menu button on a phone, otherwise the search button.
      searchFocusReturnRef.current =
        focusOrigin?.isConnected === true ? focusOrigin : null;
      setSearchFocusRequested(focusInput);
      setSearchOpen(true);
    },
    [],
  );
  const closeSearch = useCallback(() => {
    setSearchOpen(false);
    setSearchFocusRequested(false);
  }, []);
  const navigateFromSearch = useCallback(() => {
    searchWasOpenRef.current = false;
    searchFocusReturnRef.current = null;
    setSearchOpen(false);
    setSearchFocusRequested(false);
  }, []);
  // Sidebar links, history and keyboard shortcuts can navigate independently
  // of the search panel. Reveal their destination instead of covering it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: location.key is the navigation trigger
  useEffect(() => {
    setDrawerOpen(false);
    navigateFromSearch();
  }, [location.key, navigateFromSearch]);
  const openSearchFromShortcut = useCallback(
    (focusOrigin: HTMLElement | null) => openSearch(true, focusOrigin),
    [openSearch],
  );
  const openShortcuts = useCallback((focusOrigin: HTMLElement | null) => {
    shortcutFocusReturnRef.current =
      focusOrigin?.isConnected === true ? focusOrigin : footerRef.current;
    setShortcutsOpen(true);
  }, []);
  const openShortcutsFromShortcut = useCallback(
    (focusOrigin: HTMLElement | null) => openShortcuts(focusOrigin),
    [openShortcuts],
  );
  const closeShortcuts = useCallback(() => {
    setShortcutsOpen(false);
  }, []);
  useEffect(() => {
    if (searchOpen) {
      searchWasOpenRef.current = true;
      return;
    }
    if (!searchWasOpenRef.current) return;
    searchWasOpenRef.current = false;
    const focusTarget = searchFocusReturnRef.current;
    searchFocusReturnRef.current = null;
    const drawerOpener = rootRef.current?.querySelector<HTMLElement>(
      "[data-cockpit-drawer-opener]",
    );
    const destination =
      focusTarget?.isConnected === true
        ? focusTarget
        : (drawerOpener ?? searchTriggerRef.current);
    destination?.focus({ preventScroll: true });
  }, [searchOpen]);
  const showSessionHeader = Boolean(sessionProjectId) && !searchOpen;
  useCockpitShortcuts({
    drawerOpen,
    navigation,
    newSessionHref:
      showSessionHeader && sessionProjectId
        ? navigation.newSessionIn(sessionProjectId)
        : navigation.newSession,
    onCloseDrawer: closeDrawer,
    onCloseHelp: closeShortcuts,
    onCloseSearch: closeSearch,
    onOpenHelp: openShortcutsFromShortcut,
    onOpenSearch: openSearchFromShortcut,
    rootRef,
    searchOpen,
    shortcutsOpen,
  });
  const hasCatalog = catalogData.catalog.projects.length > 0;
  const pathname = location.pathname.replace(/\/$/, "");
  const currentView = new URLSearchParams(location.search).get("view");
  const settingsOpen =
    pathname === navigation.cockpit && currentView === "settings";
  const hasDetail =
    settingsOpen || (children !== undefined && children !== null);
  // The sidebar marks the view on screen, like the search button does, also
  // when the view carries a project filter (?view=new&project=...).
  const isCurrentView = (href: string) => {
    const target = new URL(href, "https://cockpit.invalid");
    const view = target.searchParams.get("view");
    return (
      view !== null && view === currentView && target.pathname === pathname
    );
  };
  const finishNavigation = () => {
    closeDrawer();
    navigateFromSearch();
  };
  const leaveCockpit = () => {
    rememberCockpitReturn(`${location.pathname}${location.search}`);
    finishNavigation();
  };
  const drawerAvailable = mobileLayout && !searchOpen;
  const drawerVisible = drawerOpen && drawerAvailable;
  useEffect(() => {
    if (!drawerAvailable) closeDrawer();
  }, [drawerAvailable, closeDrawer]);
  const catalogProps = {
    basePath,
    catalog: catalogData.catalog,
    error: catalogData.error,
    hasMore: catalogData.hasMore,
    loading: catalogData.loading,
    onLoadMore: catalogData.loadMore,
    organization: catalogData.organization,
  };
  const navigationContent = (
    <CockpitNavigation
      studio={design === "studio"}
      basePath={basePath}
      catalog={<CockpitCatalog {...catalogProps} />}
      footerRef={footerRef}
      hostSwitch={peer && <CockpitHostSwitch peer={peer} variant="compact" />}
      isCurrentView={isCurrentView}
      mobile={mobileLayout}
      navigation={navigation}
      onNavigate={finishNavigation}
      onSearch={() => openSearch(true, searchTriggerRef.current)}
      searchOpen={searchOpen}
      searchRef={searchTriggerRef}
    />
  );
  const stateCopy = {
    empty: {
      title: "",
      body: "",
      status: t("cockpitStatusConnected"),
    },
    loading: {
      title: t("cockpitLoadingTitle"),
      body: t("cockpitLoadingBody"),
      status: t("cockpitStatusConnecting"),
    },
    offline: {
      title: t("cockpitOfflineTitle"),
      body: t("cockpitOfflineBody"),
      status: t("cockpitStatusOffline"),
    },
    error: {
      title: t("cockpitErrorTitle"),
      body: t("cockpitErrorBody"),
      status: t("cockpitStatusError"),
    },
  }[shellState.kind];

  const nowView = useMemo(
    () => createCockpitNow(catalogData.catalog),
    [catalogData.catalog],
  );
  const shownUnderNow = useMemo(
    () => cockpitNowSessionKeys(nowView),
    [nowView],
  );
  const nowProjectIds = useMemo(
    () =>
      catalogData.catalog.projects.flatMap((project) =>
        project.id ? [project.id] : [],
      ),
    [catalogData.catalog],
  );
  const homeState = (
    <section
      className={stateStyles.statePanel}
      data-catalog={hasCatalog ? "true" : "false"}
      data-state={shellState.kind}
    >
      {shellState.kind === "empty" ? (
        // Nothing to report: a line of German literature instead of
        // an explanation (Joscha 26.09.2026).
        <CockpitQuote />
      ) : (
        <>
          <span className={stateStyles.stateIcon}>
            <StateIcon kind={shellState.kind} />
          </span>
          <div
            aria-live="polite"
            role={shellState.kind === "error" ? "alert" : "status"}
          >
            <p className={styles.stateKicker}>{stateCopy.status}</p>
            <h2>{stateCopy.title}</h2>
            <p className={stateStyles.stateBody}>{stateCopy.body}</p>
          </div>
        </>
      )}
      {/* With this machine down, the other one is the way on. A cached page
          may report its transport ready, so a failed catalog counts too. */}
      {peer && (shellState.kind !== "empty" || catalogData.error) && (
        <CockpitHostSwitch peer={peer} variant="full" />
      )}
      <Link className={styles.secondaryAction} to={navigation.classicSessions}>
        <PcIcon name="forum" />
        <span>{t("cockpitOpenClassic")}</span>
      </Link>
    </section>
  );

  return (
    <main
      className={`${themeStyles.root} ${pcTokens.cockpit}`}
      data-palette={palette}
      // Global tokens (code, diff and provider colours, color-scheme) and
      // popovers follow the nearest data-theme; the Cockpit's own mode must
      // win over the classic app's preference on <html>.
      data-theme={resolvedTheme}
      data-keyboard={viewport.keyboardOpen ? "open" : "closed"}
      // A file dropped beside a drop surface would make the browser open it
      // and leave the Cockpit; refuse it instead.
      onDragOver={(event) => {
        if (event.defaultPrevented) return;
        if (!Array.from(event.dataTransfer.types).includes("Files")) return;
        event.preventDefault();
        event.dataTransfer.dropEffect = "none";
      }}
      onDrop={(event) => {
        if (event.defaultPrevented) return;
        if (event.dataTransfer.files.length > 0) event.preventDefault();
      }}
      ref={rootRef}
      style={{ ...viewport.style, ...sidebarWidth.style }}
    >
      {!mobileLayout && (
        <aside
          aria-label={t("cockpitNavigationAria")}
          className={styles.sidebar}
          inert={shortcutsOpen}
        >
          {navigationContent}
          {sidebarWidth.handleProps && (
            <div
              className={resizeStyles.handle}
              {...sidebarWidth.handleProps}
            />
          )}
        </aside>
      )}

      <CockpitMobileDrawer
        focusReturnRef={drawerTriggerRef}
        label={t("cockpitNavigationAria")}
        onClose={closeDrawer}
        open={drawerVisible}
      >
        {navigationContent}
      </CockpitMobileDrawer>

      <CockpitShortcutDialog
        focusReturnRef={shortcutFocusReturnRef}
        onClose={closeShortcuts}
        open={shortcutsOpen}
        triggerRef={footerRef}
      />

      <section
        aria-labelledby={hasDetail || searchOpen ? undefined : "cockpit-title"}
        className={styles.workspace}
        inert={shortcutsOpen || drawerVisible}
      >
        {notice}
        <CockpitDrawerOpenerProvider
          value={drawerAvailable ? openDrawer : null}
        >
          {!hasDetail && !searchOpen && (
            <header className={styles.header}>
              <CockpitMobileHeader newSessionHref={navigation.newSession}>
                <h1 id="cockpit-title">
                  {mobileLayout
                    ? "Matrix"
                    : design === "studio"
                      ? new Date().toLocaleDateString(locale, {
                          weekday: "long",
                          day: "numeric",
                          month: "long",
                        })
                      : "Cockpit"}
                </h1>
              </CockpitMobileHeader>
              <div className={styles.headerActions}>
                {/* Connected is a quiet dot; only a disturbance shows words. */}
                <span
                  aria-label={stateCopy.status}
                  className={statusStyles.connectionStatus}
                  data-state={shellState.kind}
                  role="img"
                  title={stateCopy.status}
                >
                  <span aria-hidden="true" />
                  {shellState.kind !== "empty" && stateCopy.status}
                </span>
              </div>
            </header>
          )}

          <div
            className={styles.canvas}
            data-view={
              searchOpen
                ? "search"
                : settingsOpen
                  ? "list"
                  : hasDetail
                    ? detailView
                    : "home"
            }
          >
            {searchOpen ? (
              <CockpitSearchPanel
                basePath={basePath}
                focusOnOpen={searchFocusRequested}
                onClose={closeSearch}
                onNavigate={navigateFromSearch}
              />
            ) : settingsOpen ? (
              <CockpitSettings
                appearance={{
                  design,
                  palettes,
                  theme,
                  onDesignChange,
                  onPaletteChange,
                  onThemeChange,
                }}
                mobile={mobileLayout}
                navigation={navigation}
                onLeave={leaveCockpit}
                onOpenShortcuts={openShortcuts}
              />
            ) : hasDetail ? (
              children
            ) : (
              <>
                {mobileLayout && shellState.kind === "empty" && (
                  <CockpitHomeNow
                    basePath={basePath}
                    fallback={null}
                    organization={catalogData.organization}
                    projectIds={nowProjectIds}
                    view={nowView}
                  />
                )}
                {mobileLayout && (
                  <div className={styles.mobileCatalog}>
                    <CockpitCatalog
                      {...catalogProps}
                      alreadyShown={
                        shellState.kind === "empty" ? shownUnderNow : undefined
                      }
                    />
                  </div>
                )}
                {!mobileLayout && shellState.kind === "empty" ? (
                  <CockpitHomeNow
                    basePath={basePath}
                    fallback={homeState}
                    organization={catalogData.organization}
                    projectIds={nowProjectIds}
                    view={nowView}
                  />
                ) : (
                  homeState
                )}
              </>
            )}
          </div>
        </CockpitDrawerOpenerProvider>
      </section>
    </main>
  );
}

const NO_ROWS: CockpitFavoriteSession[] = [];

function CockpitSourcePage() {
  const runtime = useCurrentSourceRuntime();
  const peerConfig = useCockpitPeerConfig();
  const basePath = useRemoteBasePath();
  const { projectId, sessionId } = useParams<{
    projectId: string;
    sessionId: string;
  }>();
  const [searchParams] = useSearchParams();
  const view = sessionId ? null : searchParams.get("view");
  const newSession = view === "new";
  const listView =
    view === "sessions" || view === "projects" || view === "hidden";
  // Subscribe to the derived primitive only: getSnapshot() returns a fresh
  // object on every call, which makes useSyncExternalStore loop forever
  // (React error 185). useActivityBusState selects `.state` for the same reason.
  const shellKind = useSyncExternalStore(
    (listener) => runtime.transport.status.subscribe(listener),
    () => deriveCockpitShellState(runtime.transport.status.getSnapshot()).kind,
    () => deriveCockpitShellState(runtime.transport.status.getSnapshot()).kind,
  );
  const appearance = useCockpitAppearance();
  const baseCatalogData = useCockpitCatalog(shellKind);
  const [workingElsewhereId, setWorkingElsewhereId] = useState<string | null>(
    null,
  );
  const reportWorkingElsewhere = useCallback(
    (id: string, working: boolean) =>
      setWorkingElsewhereId((current) =>
        working ? id : current === id ? null : current,
      ),
    [],
  );
  const catalogData = useMemo(() => {
    const catalog = markCockpitSessionWorkingElsewhere(
      baseCatalogData.catalog,
      workingElsewhereId,
    );
    return catalog === baseCatalogData.catalog
      ? baseCatalogData
      : { ...baseCatalogData, catalog };
  }, [baseCatalogData, workingElsewhereId]);

  const nowView = useMemo(
    () => createCockpitNow(catalogData.catalog),
    [catalogData.catalog],
  );
  // Here rather than in the "Jetzt" view: the list shows how a turn ended
  // while a session fills the screen, too. Offline or failing, every session
  // reads as an error, so nothing is asked then.
  useCockpitNowPreviews(shellKind === "empty" ? nowView.needText : NO_ROWS);
  useCockpitReadOnOpen(sessionId);

  const nextSession = useMemo(() => {
    // Offline or failing, every session reads as an error; no queue then.
    if (!sessionId || shellKind !== "empty") return undefined;
    const next = nextCockpitSession(nowView, sessionId);
    if (!next?.session.projectId) return undefined;
    return {
      href: createCockpitNavigation(basePath).session(
        next.session.projectId,
        next.session.id,
      ),
      title: next.session.title,
    };
  }, [basePath, nowView, sessionId, shellKind]);

  return (
    <CockpitShell
      design={appearance.design}
      onDesignChange={appearance.setDesign}
      palettes={appearance.palettes}
      basePath={basePath}
      catalogData={catalogData}
      onPaletteChange={appearance.setPalette}
      onThemeChange={appearance.setTheme}
      resolvedTheme={appearance.resolvedTheme}
      shellState={{ kind: shellKind }}
      theme={appearance.theme}
      notice={<CockpitCodexUpdateNotice basePath={basePath} />}
      peer={peerConfig?.peer}
      detailView={newSession ? "new" : listView ? "list" : "session"}
      sessionProjectId={sessionId ? projectId : undefined}
    >
      {view === "sessions" ? (
        <CockpitSessionsView
          basePath={basePath}
          key={searchParams.get("project") ?? ""}
          organization={catalogData.organization}
          projectId={searchParams.get("project")}
          shellKind={shellKind}
        />
      ) : view === "hidden" ? (
        <CockpitHiddenView
          basePath={basePath}
          organization={catalogData.organization}
          shellKind={shellKind}
        />
      ) : view === "projects" ? (
        <CockpitProjectsView basePath={basePath} />
      ) : newSession ? (
        <CockpitNewSession
          basePath={basePath}
          key={searchParams.get("project") ?? ""}
          projectId={searchParams.get("project")}
        />
      ) : projectId && sessionId ? (
        <CockpitSessionDetail
          basePath={basePath}
          key={`${projectId}\0${sessionId}`}
          studio={appearance.design === "studio"}
          nextSession={nextSession}
          onWorkingElsewhereChange={reportWorkingElsewhere}
          projectId={projectId}
          projectPath={
            catalogData.catalog.projects.find(
              (project) => project.id === projectId,
            )?.path
          }
          renameSession={catalogData.organization.renameSession}
          selfLabel={peerConfig?.selfLabel}
          sessionId={sessionId}
          shellKind={shellKind}
        />
      ) : undefined}
    </CockpitShell>
  );
}

export function CockpitPage() {
  const runtime = useCurrentSourceRuntime();
  return <CockpitSourcePage key={runtime.sourceKey} />;
}
