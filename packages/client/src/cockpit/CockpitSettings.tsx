import { useEffect, useRef } from "react";
import { Link } from "react-router-dom";
import { Button, buttonClassName } from "../components/ui/Button";
import { useI18n } from "../i18n";
import {
  CockpitAppearanceControls,
  type CockpitAppearanceControlsProps,
} from "./CockpitAppearanceControls";
import { CockpitMobileHeader } from "./CockpitMobileHeader";
import styles from "./CockpitSettings.module.css";
import type { CockpitNavigation } from "./core/navigation";
import { PcIcon } from "./pocketclot/PcIcon";

export function CockpitSettings({
  appearance,
  mobile,
  navigation,
  onLeave,
  onOpenShortcuts,
}: {
  appearance: CockpitAppearanceControlsProps;
  mobile: boolean;
  navigation: CockpitNavigation;
  onLeave: () => void;
  onOpenShortcuts: (origin: HTMLElement) => void;
}) {
  const { t } = useI18n();
  const headingRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    headingRef.current?.focus({ preventScroll: true });
  }, []);

  // The links share the shortcuts button's look, so the row reads as one.
  const actionLinkClass = buttonClassName({
    size: "large",
    touchTarget: "large",
    variant: "outline",
  });

  return (
    <section className={styles.root} aria-labelledby="cockpit-settings-title">
      <CockpitMobileHeader>
        <h1 id="cockpit-settings-title" ref={headingRef} tabIndex={-1}>
          {t("cockpitSettingsTitle")}
        </h1>
      </CockpitMobileHeader>

      <CockpitAppearanceControls {...appearance} />

      <div className={styles.actions}>
        <Button
          aria-keyshortcuts="?"
          onClick={(event) => onOpenShortcuts(event.currentTarget)}
          size="large"
          touchTarget="large"
          variant="outline"
        >
          <PcIcon name="key" />
          {t("cockpitShortcutsNav")}
        </Button>
        <Link className={actionLinkClass} to={navigation.hidden}>
          <PcIcon name="visibility-off" />
          {t("cockpitHiddenNav")}
        </Link>
        <Link
          aria-label={mobile ? undefined : t("cockpitSettingsNewTab")}
          className={actionLinkClass}
          onClick={mobile ? onLeave : undefined}
          rel={mobile ? undefined : "noopener"}
          target={mobile ? undefined : "_blank"}
          to={navigation.settings}
        >
          <PcIcon name="settings" />
          {t("cockpitClassicSettings")}
        </Link>
      </div>
    </section>
  );
}
