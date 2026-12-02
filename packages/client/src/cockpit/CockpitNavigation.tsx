import {
  type ReactNode,
  type RefObject,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Link } from "react-router-dom";
import { Button, ButtonBase } from "../components/ui/Button";
import { Popover } from "../components/ui/Popover";
import { useI18n } from "../i18n";
import {
  CockpitAppearanceControls,
  type CockpitAppearanceControlsProps,
} from "./CockpitAppearanceControls";
import { CockpitSearchPanel } from "./CockpitSearchPanel";
import { PcIcon } from "./pocketclot/PcIcon";
import type { createCockpitNavigation } from "./core/navigation";
import styles from "./CockpitPageDrawer.module.css";

interface CockpitNavigationProps {
  appearance: CockpitAppearanceControlsProps;
  catalog: ReactNode;
  hostSwitch: ReactNode;
  isCurrentView: (href: string) => boolean;
  mobile: boolean;
  navigation: ReturnType<typeof createCockpitNavigation>;
  newSession: boolean;
  onNavigate: () => void;
  onSearch: () => void;
  onSettings: () => void;
  onShortcuts: (origin: HTMLElement | null) => void;
  searchOpen: boolean;
  searchRef: RefObject<HTMLButtonElement | null>;
  footerRef: RefObject<HTMLButtonElement | null>;
  basePath: string;
}

export function CockpitNavigation({
  appearance,
  basePath,
  catalog,
  footerRef,
  hostSwitch,
  isCurrentView,
  mobile,
  navigation,
  newSession,
  onNavigate,
  onSearch,
  onSettings,
  onShortcuts,
  searchOpen,
  searchRef,
}: CockpitNavigationProps) {
  const { t } = useI18n();
  const [footerOpen, setFooterOpen] = useState(false);
  const menuLabel = t("cockpitNavigationMore");
  const settingsRef = useRef<HTMLAnchorElement>(null);
  useLayoutEffect(() => {
    if (footerOpen) settingsRef.current?.focus({ preventScroll: true });
  }, [footerOpen]);
  const current = (href: string) => (isCurrentView(href) ? "page" : undefined);
  const newSessionLink = (className: string | undefined) => (
    <Link
      aria-current={current(navigation.newSession)}
      aria-keyshortcuts="N"
      className={className}
      onClick={onNavigate}
      to={navigation.newSession}
    >
      <PcIcon name="new-chat" />
      {t("sidebarNewSession")}
    </Link>
  );

  const sessionLinks = (
    <nav aria-label={t("cockpitNavigationAria")} className={styles.nav}>
      {!mobile && newSession && newSessionLink(styles.item)}
      {!mobile && (
        <Button
          aria-keyshortcuts="/"
          aria-pressed={searchOpen}
          className={styles.action}
          onClick={onSearch}
          ref={searchRef}
          size="large"
          variant="ghost"
        >
          <PcIcon name="search" />
          <span className={styles.actionLabel}>
            {t("cockpitGlobalSearchNav")}
          </span>
          <span aria-hidden="true" className={styles.shortcut}>
            /
          </span>
          {/* Both desktop positions belong to the same keyboard control. */}
          <span aria-hidden="true" className={styles.topSearch}>
            <PcIcon name="search" />
          </span>
        </Button>
      )}
      <Link
        aria-current={current(navigation.sessions)}
        className={styles.item}
        onClick={onNavigate}
        to={navigation.sessions}
      >
        <PcIcon name="forum" />
        {t("sidebarAllSessions")}
      </Link>
      <Link
        aria-current={current(navigation.projects)}
        className={styles.item}
        onClick={onNavigate}
        to={navigation.projects}
      >
        <PcIcon name="file" />
        {t("sidebarProjects")}
      </Link>
    </nav>
  );

  return (
    <div
      className={styles.navigation}
      data-layout={mobile ? "drawer" : "sidebar"}
    >
      <div className={styles.top}>
        <Link
          className={styles.brand}
          onClick={onNavigate}
          to={navigation.cockpit}
        >
          {!mobile && (
            <svg
              aria-hidden="true"
              className={styles.brandIcon}
              viewBox="0 0 64 64"
            >
              <path d="M20.5 22.5 11 32l9.5 9.5M37 16.5l-10 31M43.5 22.5 53 32l-9.5 9.5" />
            </svg>
          )}
          Cockpit
        </Link>
        {hostSwitch}
      </div>
      {mobile ? (
        <CockpitSearchPanel
          basePath={basePath}
          onClose={onNavigate}
          onNavigate={onNavigate}
          drawerContent={
            <>
              {sessionLinks}
              {catalog}
            </>
          }
        />
      ) : (
        <>
          {sessionLinks}
          <div className={styles.catalog}>{catalog}</div>
        </>
      )}
      <div className={styles.footer}>
        {mobile && newSessionLink(styles.newSession)}
        {mobile ? (
          <ButtonBase
            aria-expanded={footerOpen}
            aria-haspopup="dialog"
            aria-label={menuLabel}
            className={styles.footerCircle}
            onClick={() => setFooterOpen((open) => !open)}
            ref={footerRef}
            title={menuLabel}
          >
            <PcIcon name="more" size="var(--pc-ic-lg)" />
          </ButtonBase>
        ) : (
          <Button
            aria-expanded={footerOpen}
            aria-haspopup="dialog"
            className={styles.action}
            onClick={() => setFooterOpen((open) => !open)}
            ref={footerRef}
            size="large"
            variant="ghost"
          >
            <PcIcon name="more" />
            <span className={styles.actionLabel}>{menuLabel}</span>
          </Button>
        )}
        <Popover
          anchorRef={footerRef}
          aria-label={menuLabel}
          className={styles.footerMenu}
          onClose={() => setFooterOpen(false)}
          open={footerOpen}
          placement={mobile ? "top-end" : "top-start"}
          role="dialog"
          surface="plain"
        >
          <Link
            aria-label={mobile ? undefined : t("cockpitSettingsNewTab")}
            className={styles.item}
            onClick={() => {
              setFooterOpen(false);
              if (mobile) onSettings();
            }}
            ref={settingsRef}
            rel={mobile ? undefined : "noopener"}
            target={mobile ? undefined : "_blank"}
            to={navigation.settings}
          >
            <PcIcon name="settings" />
            {t("sidebarSettings")}
          </Link>
          <div className={styles.appearance}>
            <CockpitAppearanceControls {...appearance} />
          </div>
          <Button
            aria-keyshortcuts="?"
            className={styles.action}
            onClick={() => {
              setFooterOpen(false);
              onShortcuts(footerRef.current);
            }}
            size="large"
            touchTarget="large"
            variant="ghost"
          >
            <PcIcon name="key" />
            <span className={styles.actionLabel}>
              {t("cockpitShortcutsNav")}
            </span>
          </Button>
          <Link
            aria-current={current(navigation.hidden)}
            className={styles.item}
            onClick={() => {
              setFooterOpen(false);
              onNavigate();
            }}
            to={navigation.hidden}
          >
            <PcIcon name="visibility-off" />
            {t("cockpitHiddenNav")}
          </Link>
        </Popover>
      </div>
    </div>
  );
}
