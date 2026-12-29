import { describe, expect, it } from "vitest";
import {
  DEFAULT_COCKPIT_APPEARANCE,
  parseCockpitAppearance,
  readCockpitAppearance,
  resolveCockpitTheme,
  saveCockpitAppearance,
} from "./appearance";

describe("Cockpit appearance", () => {
  it("ignores legacy accents while retaining the user's theme", () => {
    expect(
      parseCockpitAppearance(
        JSON.stringify({ version: 1, theme: "dark", accent: "violet" }),
      ),
    ).toEqual({ ...DEFAULT_COCKPIT_APPEARANCE, theme: "dark" });
  });

  it.each([null, "not-json", '{"version":3,"theme":"dark"}'])(
    "falls back safely for unsupported storage value %s",
    (raw) => {
      expect(parseCockpitAppearance(raw)).toEqual(DEFAULT_COCKPIT_APPEARANCE);
    },
  );

  it("preserves a valid palette when the other mode has an obsolete value", () => {
    expect(
      parseCockpitAppearance(
        JSON.stringify({
          version: 2,
          theme: "light",
          palettes: { light: "forest_sage", dark: "yellow" },
        }),
      ),
    ).toEqual({
      design: "standard",
      theme: "light",
      palettes: { light: "forest_sage", dark: "midnight_atelier" },
    });
  });

  it("keeps defaults when browser storage is unavailable", () => {
    const storage = {
      getItem: () => {
        throw new Error("unavailable");
      },
    };
    expect(readCockpitAppearance(storage)).toEqual(DEFAULT_COCKPIT_APPEARANCE);
    expect(() =>
      saveCockpitAppearance(
        {
          setItem: () => {
            throw new Error("full");
          },
        },
        { ...DEFAULT_COCKPIT_APPEARANCE, theme: "dark" },
      ),
    ).not.toThrow();
  });

  it("resolves auto from the system while explicit choices stay stable", () => {
    expect(resolveCockpitTheme("auto", true)).toBe("dark");
    expect(resolveCockpitTheme("auto", false)).toBe("light");
    expect(resolveCockpitTheme("light", true)).toBe("light");
    expect(resolveCockpitTheme("dark", false)).toBe("dark");
  });
});
