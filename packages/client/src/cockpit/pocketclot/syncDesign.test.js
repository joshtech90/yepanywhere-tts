import { expect, it } from "vitest";
import {
  extractIcons,
  transformPalettes,
  transformTokens,
} from "../../../../../scripts/sync-pocketclot-design.mjs";

it("scopes PocketClot palettes and dependent tokens and extracts icon paths", () => {
  const palettes = transformPalettes(`
    :root, [data-theme="light"] { --bg: white; }
    [data-theme="dark"] { --bg: black; }
    [data-theme="dark"][data-palette="forest_sage"] { --bg: green; }
  `);
  expect(palettes).toContain(
    'html[data-pc-theme="light"]:not([data-pc-palette]) { --pc-bg: white; }',
  );
  expect(palettes).toContain(
    'html[data-pc-theme="dark"]:not([data-pc-palette]) { --pc-bg: black; }',
  );
  expect(palettes).toContain(
    'html[data-pc-theme="dark"][data-pc-palette="forest_sage"]',
  );
  expect(palettes).toContain(
    '.palettePreview[data-pc-theme="dark"][data-pc-palette="forest_sage"]',
  );

  const tokens = transformTokens(`
    :root { --radius: 12px; }
    [data-theme="dark"] { --menu-shadow: 0 0 0 1px var(--border); }
    button { color: red; }
  `);
  expect(tokens).toContain("html[data-pc-theme]:has(.cockpit)");
  expect(tokens).toContain("--pc-radius: 12px;");
  expect(tokens).toContain('html[data-pc-theme="dark"]:has(.cockpit)');
  expect(tokens).toContain("--pc-menu-shadow: 0 0 0 1px var(--pc-border);");
  expect(tokens).not.toContain("button");

  expect(
    extractIcons(`
      <symbol viewBox="0 -960 960 960" id="icon-arrow-up">
        <path fill="currentColor" d="M1 2Z" />
      </symbol>
      <symbol id="logo"><path d="M3 4Z" /></symbol>
    `),
  ).toEqual({ "arrow-up": "M1 2Z" });
});
