export const COCKPIT_APPEARANCE_STORAGE_KEY = "yep-anywhere-cockpit-appearance";

export const COCKPIT_THEMES = ["auto", "light", "dark"] as const;
export const COCKPIT_PALETTES = [
  { id: "midnight_atelier", name: "Midnight Atelier" },
  { id: "nordic_blue", name: "Nordic Blue" },
  { id: "forest_sage", name: "Forest Sage" },
  { id: "plum_dusk", name: "Plum Dusk" },
  { id: "graphite_mono", name: "Graphite Mono" },
  { id: "chatgpt", name: "ChatGPT" },
] as const;

export type CockpitDesign = "standard" | "studio";
export type CockpitTheme = (typeof COCKPIT_THEMES)[number];
export type CockpitResolvedTheme = Exclude<CockpitTheme, "auto">;
export type CockpitPalette = (typeof COCKPIT_PALETTES)[number]["id"];

export interface CockpitAppearance {
  design: CockpitDesign;
  theme: CockpitTheme;
  palettes: Record<CockpitResolvedTheme, CockpitPalette>;
}

interface StoredCockpitAppearance extends CockpitAppearance {
  version: 2;
}

export const DEFAULT_COCKPIT_APPEARANCE: CockpitAppearance = {
  design: "standard",
  theme: "auto",
  palettes: { light: "nordic_blue", dark: "midnight_atelier" },
};

function includesValue<T extends string>(
  values: readonly T[],
  value: unknown,
): value is T {
  return typeof value === "string" && values.includes(value as T);
}

export function parseCockpitAppearance(raw: string | null): CockpitAppearance {
  if (!raw) return DEFAULT_COCKPIT_APPEARANCE;

  try {
    const parsed = JSON.parse(raw) as {
      version?: unknown;
      design?: unknown;
      theme?: unknown;
      palettes?: { light?: unknown; dark?: unknown };
    } | null;
    if (parsed?.version !== 1 && parsed?.version !== 2) {
      return DEFAULT_COCKPIT_APPEARANCE;
    }
    const defaults = DEFAULT_COCKPIT_APPEARANCE;
    const paletteIds = COCKPIT_PALETTES.map(({ id }) => id);
    const palettes = parsed.version === 2 ? parsed.palettes : undefined;
    return {
      design:
        parsed.version === 2 && parsed.design === "studio"
          ? "studio"
          : defaults.design,
      theme: includesValue(COCKPIT_THEMES, parsed.theme)
        ? parsed.theme
        : defaults.theme,
      palettes: {
        light: includesValue(paletteIds, palettes?.light)
          ? palettes.light
          : defaults.palettes.light,
        dark: includesValue(paletteIds, palettes?.dark)
          ? palettes.dark
          : defaults.palettes.dark,
      },
    };
  } catch {
    return DEFAULT_COCKPIT_APPEARANCE;
  }
}

export function readCockpitAppearance(
  storage: Pick<Storage, "getItem"> | null,
): CockpitAppearance {
  try {
    return parseCockpitAppearance(
      storage?.getItem(COCKPIT_APPEARANCE_STORAGE_KEY) ?? null,
    );
  } catch {
    return DEFAULT_COCKPIT_APPEARANCE;
  }
}

export function saveCockpitAppearance(
  storage: Pick<Storage, "setItem"> | null,
  appearance: CockpitAppearance,
): void {
  try {
    const stored: StoredCockpitAppearance = { version: 2, ...appearance };
    storage?.setItem(COCKPIT_APPEARANCE_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Private browsing and full storage must not make the Cockpit unusable.
  }
}

export function resolveCockpitTheme(
  theme: CockpitTheme,
  prefersDark: boolean,
): CockpitResolvedTheme {
  if (theme === "auto") return prefersDark ? "dark" : "light";
  return theme;
}
