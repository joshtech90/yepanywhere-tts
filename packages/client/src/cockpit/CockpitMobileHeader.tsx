import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ButtonBase } from "../components/ui/Button";
import { useI18n } from "../i18n";
import { useCockpitDrawerOpener } from "./CockpitMobileDrawer";
import { PcIcon } from "./pocketclot/PcIcon";
import styles from "./CockpitMobileHeader.module.css";

export function CockpitDrawerButton() {
  const { t } = useI18n();
  const openDrawer = useCockpitDrawerOpener();
  if (!openDrawer) return null;
  const label = t("cockpitMenuOpen");
  return (
    <ButtonBase
      aria-haspopup="dialog"
      aria-label={label}
      className={styles.circle}
      data-cockpit-drawer-opener=""
      onClick={openDrawer}
      title={label}
    >
      <PcIcon name="menu-short" size="var(--pc-ic-lg)" />
    </ButtonBase>
  );
}

export function CockpitMobileHeader({
  children,
  newSessionHref,
}: {
  children: ReactNode;
  newSessionHref?: string;
}) {
  const { t } = useI18n();
  const openDrawer = useCockpitDrawerOpener();
  const newSession = t("sidebarNewSession");
  return (
    <div className={styles.header}>
      <CockpitDrawerButton />
      <div className={styles.title}>{children}</div>
      {openDrawer && newSessionHref && (
        <div className={styles.pill}>
          <Link
            aria-keyshortcuts="N"
            aria-label={newSession}
            className={styles.newSession}
            title={newSession}
            to={newSessionHref}
          >
            <PcIcon name="new-chat" size="var(--pc-ic-lg)" />
          </Link>
        </div>
      )}
    </div>
  );
}
