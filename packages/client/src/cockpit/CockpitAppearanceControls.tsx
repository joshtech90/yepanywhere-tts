import { Button } from "../components/ui/Button";
import { useI18n } from "../i18n";
import styles from "./CockpitAppearanceControls.module.css";
import {
  COCKPIT_PALETTES,
  COCKPIT_THEMES,
  type CockpitAppearance,
  type CockpitPalette,
  type CockpitResolvedTheme,
  type CockpitTheme,
} from "./core/appearance";
import paletteStyles from "./pocketclot/palettes.module.css";

export interface CockpitAppearanceControlsProps extends CockpitAppearance {
  onPaletteChange: (
    mode: CockpitResolvedTheme,
    palette: CockpitPalette,
  ) => void;
  onThemeChange: (theme: CockpitTheme) => void;
}

export function CockpitAppearanceControls({
  palettes,
  theme,
  onPaletteChange,
  onThemeChange,
}: CockpitAppearanceControlsProps) {
  const { t } = useI18n();
  const themeLabels: Record<CockpitTheme, string> = {
    auto: t("themeAuto"),
    light: t("themeLight"),
    dark: t("themeDark"),
  };

  return (
    <div className={styles.root}>
      <fieldset className={styles.controlGroup}>
        <legend className={styles.controlLabel}>
          {t("appearanceThemeTitle")}
        </legend>
        <div className={styles.segmentedControl}>
          {COCKPIT_THEMES.map((choice) => (
            <Button
              variant="ghost"
              touchTarget="large"
              aria-pressed={theme === choice}
              key={choice}
              onClick={() => onThemeChange(choice)}
              type="button"
            >
              {themeLabels[choice]}
            </Button>
          ))}
        </div>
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
                size="small"
                textFlow="wrap"
                touchTarget="large"
                type="button"
                variant="outline"
              >
                <span
                  aria-hidden="true"
                  className={`${styles.paletteSwatch} ${paletteStyles.palettePreview}`}
                  data-pc-theme={mode}
                  data-pc-palette={id}
                />
                {name}
              </Button>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  );
}
