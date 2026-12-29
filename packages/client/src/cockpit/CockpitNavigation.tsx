import type { ReactNode, RefObject } from "react";
import { Link } from "react-router-dom";
import { ButtonBase } from "../components/ui/Button";
import { useI18n } from "../i18n";
import { CockpitSearchPanel } from "./CockpitSearchPanel";
import { PcIcon } from "./pocketclot/PcIcon";
import type { createCockpitNavigation } from "./core/navigation";
import styles from "./CockpitPageDrawer.module.css";

interface CockpitNavigationProps {
  catalog: ReactNode;
  hostSwitch: ReactNode;
  isCurrentView: (href: string) => boolean;
  mobile: boolean;
  studio: boolean;
  navigation: ReturnType<typeof createCockpitNavigation>;
  onNavigate: () => void;
  onSearch: () => void;
  searchOpen: boolean;
  searchRef: RefObject<HTMLButtonElement | null>;
  footerRef: RefObject<HTMLAnchorElement | null>;
  basePath: string;
}

export function CockpitNavigation({
  basePath,
  catalog,
  footerRef,
  hostSwitch,
  isCurrentView,
  mobile,
  studio,
  navigation,
  onNavigate,
  onSearch,
  searchOpen,
  searchRef,
}: CockpitNavigationProps) {
  const { t } = useI18n();
  const settingsLabel = t("cockpitSettingsTitle");
  const rail = studio && !mobile;
  const railLabel = (label: string) =>
    rail ? { "aria-label": label, title: label } : {};
  const current = (href: string) => (isCurrentView(href) ? "page" : undefined);
  const newSessionLink = (className: string | undefined) => (
    <Link
      {...railLabel(t("sidebarNewSession"))}
      aria-current={current(navigation.newSession)}
      aria-keyshortcuts="N"
      className={className}
      onClick={onNavigate}
      to={navigation.newSession}
    >
      <PcIcon name="new-chat" />
      {!rail && t("sidebarNewSession")}
    </Link>
  );

  const sessionLinks = (
    <nav aria-label={t("cockpitNavigationAria")} className={styles.nav}>
      {!mobile && newSessionLink(styles.item)}
      {!mobile && (
        <ButtonBase
          {...railLabel(t("cockpitSearchPlaceholder"))}
          aria-keyshortcuts="/"
          aria-pressed={searchOpen}
          className={styles.item}
          onClick={onSearch}
          ref={searchRef}
        >
          <PcIcon name="search" />
          {!rail && t("cockpitSearchPlaceholder")}
          <span aria-hidden="true" className={styles.shortcut}>
            /
          </span>
          {/* Both desktop positions belong to the same keyboard control. */}
          <span aria-hidden="true" className={styles.topSearch}>
            <PcIcon name="search" />
          </span>
        </ButtonBase>
      )}
      <Link
        {...railLabel(t("sidebarAllSessions"))}
        aria-current={current(navigation.sessions)}
        className={styles.item}
        onClick={onNavigate}
        to={navigation.sessions}
      >
        <PcIcon name="forum" />
        {!rail && t("sidebarAllSessions")}
      </Link>
      <Link
        {...railLabel(t("sidebarProjects"))}
        aria-current={current(navigation.projects)}
        className={styles.item}
        onClick={onNavigate}
        to={navigation.projects}
      >
        <PcIcon name="file" />
        {!rail && t("sidebarProjects")}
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
          {(!mobile || studio) && (
            <svg
              aria-hidden="true"
              className={styles.brandIcon}
              viewBox="0 0 64 64"
            >
              <path
                d={
                  studio
                    ? "M14 47V17l18 20 18-20v30"
                    : "M20.5 22.5 11 32l9.5 9.5M37 16.5l-10 31M43.5 22.5 53 32l-9.5 9.5"
                }
              />
            </svg>
          )}
          Matrix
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
        <Link
          aria-current={current(navigation.cockpitSettings)}
          aria-label={settingsLabel}
          className={mobile ? styles.footerCircle : styles.settingsLink}
          onClick={onNavigate}
          ref={footerRef}
          title={settingsLabel}
          to={navigation.cockpitSettings}
        >
          <PcIcon name="settings" size="var(--pc-ic-lg)" />
        </Link>
      </div>
    </div>
  );
}
