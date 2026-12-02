import { type MouseEvent, memo } from "react";
import { Link } from "react-router-dom";
import type { PopoverPoint } from "../components/ui/Popover";
import { useI18n, type TranslationFn } from "../i18n";
import {
  CockpitProviderLogo,
  cockpitProviderBrand,
  cockpitProviderBrandName,
} from "./CockpitProviderLogo";
import { CockpitStatusLed } from "./CockpitStatusLed";
import { formatCockpitActivityTime } from "./core/activityTime";
import type {
  CockpitCatalogSession,
  CockpitSessionStatus,
} from "./core/catalog";
import { cockpitLedToneForStatus } from "./core/statusLed";
import styles from "./CockpitSessionRow.module.css";
import { useCockpitLongPress } from "./useCockpitLongPress";

export type CockpitSessionMenuAnchor = PopoverPoint;

export interface CockpitSessionRowProps {
  /** The session open on screen, marked like a hovered row. */
  active?: boolean;
  href: string;
  projectName?: string;
  session: CockpitCatalogSession;
  onOpenMenu: (
    session: CockpitCatalogSession,
    anchor: CockpitSessionMenuAnchor,
  ) => void;
}

export function cockpitSessionStatusLabel(
  status: CockpitSessionStatus,
  t: TranslationFn,
): string {
  switch (status) {
    case "active":
      return t("cockpitSessionStatusActive");
    case "external":
      return t("cockpitSessionStatusExternal");
    case "complete":
      return t("cockpitSessionStatusComplete");
    case "approval":
      return t("cockpitSessionStatusApproval");
    case "question":
      return t("cockpitSessionStatusQuestion");
    case "error":
      return t("cockpitSessionStatusError");
    case "offline":
      return t("cockpitSessionStatusOffline");
  }
}

/**
 * One session in a Cockpit list. Right click, the keyboard's context-menu key
 * and a long press on touch screens all open the same session menu.
 */
export const CockpitSessionRow = memo(function CockpitSessionRow({
  active = false,
  href,
  projectName,
  session,
  onOpenMenu,
}: CockpitSessionRowProps) {
  const { locale, t } = useI18n();
  const title = session.title || t("cockpitUntitledSession");
  const time = formatCockpitActivityTime(session.lastActivityAt, locale);
  const statusLabel = cockpitSessionStatusLabel(session.status, t);
  const brand = cockpitProviderBrand(session.provider);
  const logo = brand ? <CockpitProviderLogo brand={brand} /> : null;
  // Providers without a logo are still named for screen readers.
  const providerName = brand
    ? cockpitProviderBrandName(brand)
    : session.provider;
  const longPress = useCockpitLongPress((point) => onOpenMenu(session, point));

  const handleContextMenu = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    // A keyboard-invoked context menu reports no pointer position.
    if (event.clientX === 0 && event.clientY === 0) {
      const rect = event.currentTarget.getBoundingClientRect();
      onOpenMenu(session, {
        x: rect.left + 12,
        y: rect.bottom,
        origin: event.currentTarget,
      });
      return;
    }
    onOpenMenu(session, {
      x: event.clientX,
      y: event.clientY,
      origin: event.currentTarget,
    });
  };

  return (
    <Link
      aria-label={`${title}, ${providerName ? `${providerName}, ` : ""}${statusLabel}${time ? `, ${time.label}` : ""}${
        projectName ? `, ${projectName}` : ""
      }`}
      aria-current={active ? "page" : undefined}
      className={styles.row}
      data-with-project={projectName ? "true" : "false"}
      onContextMenu={handleContextMenu}
      to={href}
      {...longPress}
    >
      <CockpitStatusLed
        quiet
        label={statusLabel}
        tone={cockpitLedToneForStatus(session.status)}
      />
      <span className={styles.title}>{title}</span>
      {/* The provider logo leads the project folder, or the time in lists
          grouped by project (Joscha 29.10.2026). */}
      <span className={styles.meta}>
        <span aria-hidden="true" className={styles.time}>
          {!projectName && logo}
          {time && (
            <time dateTime={session.lastActivityAt} title={time.title}>
              {time.label}
            </time>
          )}
        </span>
        {projectName && (
          <span
            aria-hidden="true"
            className={styles.project}
            title={projectName}
          >
            {logo}
            <span className={styles.projectName}>{projectName}</span>
          </span>
        )}
      </span>
    </Link>
  );
});
