import { Button } from "../components/ui/Button";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { PcIcon } from "./pocketclot/PcIcon";
import { useI18n } from "../i18n";
import styles from "./CockpitAppearanceControls.module.css";
import {
  COCKPIT_PALETTES,
  COCKPIT_THEMES,
  type CockpitAppearance,
  type CockpitDesign,
  type CockpitPalette,
  type CockpitResolvedTheme,
  type CockpitTheme,
} from "./core/appearance";
import paletteStyles from "./pocketclot/palettes.module.css";

export interface CockpitAppearanceControlsProps extends CockpitAppearance {
  onDesignChange: (design: CockpitDesign) => void;
  onPaletteChange: (
    mode: CockpitResolvedTheme,
    palette: CockpitPalette,
  ) => void;
  onThemeChange: (theme: CockpitTheme) => void;
}

export function CockpitAppearanceControls({
  design,
  onDesignChange,
  palettes,
  theme,
  onPaletteChange,
  onThemeChange,
}: CockpitAppearanceControlsProps) {
  const { t } = useI18n();
  const appearanceLabel = t("cockpitAppearanceLabel");
  const themeOptions = {
    auto: { label: t("cockpitThemeSystem"), icon: "contrast" },
    light: { label: t("themeLight"), icon: "light-mode" },
    dark: { label: t("themeDark"), icon: "dark-mode" },
  } as const;

  return (
    <div className={styles.root}>
      <fieldset className={styles.controlGroup}>
        <legend className={styles.controlLabel}>{t("cockpitDesign")}</legend>
        <SegmentedControl
          aria-label={t("cockpitDesign")}
          layout="fill"
          onChange={onDesignChange}
          options={[
            { value: "standard", label: t("cockpitDesignStandard") },
            { value: "studio", label: t("cockpitDesignStudio") },
          ]}
          value={design}
        />
      </fieldset>
      <fieldset className={styles.controlGroup}>
        <legend className={styles.controlLabel}>{appearanceLabel}</legend>
        <SegmentedControl
          aria-label={appearanceLabel}
          layout="fill"
          onChange={onThemeChange}
          options={COCKPIT_THEMES.map((value) => ({
            value,
            label: (
              <span className={styles.choiceLabel}>
                <PcIcon name={themeOptions[value].icon} />
                {themeOptions[value].label}
              </span>
            ),
            ariaLabel: themeOptions[value].label,
            tooltip: themeOptions[value].label,
          }))}
          value={theme}
        />
      </fieldset>
      {(["light", "dark"] as const).map((mode) => (
        <fieldset className={styles.controlGroup} key={mode}>
          <legend className={styles.controlLabel}>
            {mode === "light"
              ? t("cockpitPaletteLight")
              : t("cockpitPaletteDark")}
          </legend>
          <div className={styles.paletteChoices}>
            {COCKPIT_PALETTES.map(({ id, name }) => (
              <Button
                aria-pressed={palettes[mode] === id}
                key={id}
                onClick={() => onPaletteChange(mode, id)}
                textFlow="wrap"
                touchTarget="large"
                type="button"
                variant="outline"
              >
                <span className={styles.choiceLabel}>
                  <span
                    aria-hidden="true"
                    className={`${styles.paletteSwatch} ${paletteStyles.palettePreview}`}
                    data-pc-theme={mode}
                    data-pc-palette={id}
                  />
                  {name}
                </span>
              </Button>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
