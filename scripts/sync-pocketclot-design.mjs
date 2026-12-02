import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, stat, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const annotation =
  "GENERIERT aus PocketClot, nicht von Hand aendern: pnpm design:pocketclot";
const cssHeader = `/* ${annotation} */\n\n`;
const web = "server/pocket_claude/webui";
const sources = {
  palettes: `${web}/palettes.css`,
  tokens: `${web}/style.css`,
  icons: `${web}/index.html`,
};

function prefixProperties(value) {
  return value.replace(/--([a-z][\w-]*)/g, "--pc-$1");
}

export function transformPalettes(css) {
  // PocketClot's bootstrap fallback without a mode belongs to PocketClot.
  // Cockpit always resolves a mode before mounting its theme.
  const blocks = css.matchAll(
    /\[data-theme="(light|dark)"\](?:\[data-palette="([\w-]+)"\])?\s*\{([^{}]*)\}/g,
  );
  const rules = [];
  for (const [, mode, palette, declarations] of blocks) {
    const theme = `[data-pc-theme="${mode}"]`;
    const selector = palette
      ? `${theme}[data-pc-palette="${palette}"]`
      : `${theme}:not([data-pc-palette])`;
    const preview = palette ? `,\n.palettePreview${selector}` : "";
    rules.push(`html${selector}${preview} {${prefixProperties(declarations)}}`);
  }
  if (rules.length === 0)
    throw new Error("Keine PocketClot-Paletten gefunden.");
  return cssHeader + rules.join("\n\n") + "\n";
}

export function transformTokens(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const root = clean.match(/^\s*:root\s*\{([^{}]+)\}/)?.[1];
  const dark = clean.match(/\[data-theme="dark"\]\s*\{([^{}]+)\}/)?.[1];
  if (!root || !dark) throw new Error("PocketClot-Tokenblöcke fehlen.");
  const rule = (selector, declarations) =>
    `html${selector}:has(.cockpit) {\n${declarations
      .split("\n")
      .map((line) => line.trim())
      .filter(Boolean)
      .map((line) => `  ${prefixProperties(line).replace(/:\s+/, ": ")}`)
      .join("\n")}\n}`;
  return (
    cssHeader +
    rule("[data-pc-theme]", root) +
    "\n\n" +
    rule('[data-pc-theme="dark"]', dark) +
    "\n"
  );
}

function attribute(markup, name) {
  return markup.match(new RegExp(`(?:^|\\s)${name}=(["'])(.*?)\\1`, "s"))?.[2];
}

export function extractIcons(html) {
  const icons = new Map();
  for (const [, attributes, body] of html.matchAll(
    /<symbol\b([^>]*)>([\s\S]*?)<\/symbol>/g,
  )) {
    const id = attribute(attributes, "id");
    if (!id?.startsWith("icon-")) continue;
    const name = id.slice("icon-".length);
    const paths = [...body.matchAll(/<path\b([^>]*)>/g)];
    const d = paths.length === 1 ? attribute(paths[0][1], "d") : undefined;
    if (
      !d ||
      attribute(attributes, "viewBox") !== "0 -960 960 960" ||
      icons.has(name)
    ) {
      throw new Error(`Unerwartetes PocketClot-Symbol: ${id}`);
    }
    icons.set(name, d);
  }
  if (icons.size === 0) throw new Error("Keine PocketClot-Symbole gefunden.");
  return Object.fromEntries(icons);
}

async function sync(mode) {
  if (mode !== "--check" && mode !== "--write") {
    throw new Error(
      "Aufruf: node scripts/sync-pocketclot-design.mjs --write|--check",
    );
  }

  const sourceDir =
    process.env.POCKETCLOT_DIR || join(homedir(), "Projects/PocketClaude");
  try {
    if (!(await stat(sourceDir)).isDirectory()) {
      throw new Error(`PocketClot-Pfad ist kein Ordner: ${sourceDir}`);
    }
  } catch (error) {
    if (mode !== "--check" || error.code !== "ENOENT") throw error;
    console.log(
      `PocketClot-Abgleich übersprungen (Ordner fehlt: ${sourceDir}).`,
    );
    return;
  }

  const [palettes, tokens, icons] = await Promise.all(
    Object.values(sources).map((file) => readFile(join(sourceDir, file))),
  );
  const commit = execFileSync("git", ["-C", sourceDir, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  const files = Object.fromEntries(
    Object.values(sources).map((file, index) => [
      file,
      createHash("sha256")
        .update([palettes, tokens, icons][index])
        .digest("hex"),
    ]),
  );
  const generated = {
    "palettes.module.css": transformPalettes(palettes.toString("utf8")),
    "tokens.module.css": transformTokens(tokens.toString("utf8")),
    "icons.ts":
      `// ${annotation}\n\n` +
      "// biome-ignore format: Keep one emitted path per entry.\n" +
      "export const pcIconPaths = {\n" +
      Object.entries(extractIcons(icons.toString("utf8")))
        .map(([name, d]) => {
          const key = name.includes("-") ? JSON.stringify(name) : name;
          return `  ${key}:\n    ${JSON.stringify(d)},`;
        })
        .join("\n") +
      "\n} as const;\n\nexport type PcIconName = keyof typeof pcIconPaths;\n",
    "SOURCE.json":
      JSON.stringify({ _comment: annotation, commit, files }, null, 2) + "\n",
  };

  const outputDir = fileURLToPath(
    new URL("../packages/client/src/cockpit/pocketclot/", import.meta.url),
  );
  if (mode === "--write") await mkdir(outputDir, { recursive: true });
  for (const [file, contents] of Object.entries(generated)) {
    const target = join(outputDir, file);
    if (mode === "--write") {
      await writeFile(target, contents);
      continue;
    }
    const current = await readFile(target, "utf8").catch((error) => {
      if (error.code !== "ENOENT") throw error;
      return null;
    });
    if (current !== contents) {
      console.error(`${file} weicht ab. Ausführen: pnpm design:pocketclot`);
      process.exitCode = 1;
    }
  }
  if (!process.exitCode) console.log(`PocketClot-Design: ${commit}`);
}

if (
  process.argv[1] &&
  pathToFileURL(resolve(process.argv[1])).href === import.meta.url
) {
  sync(process.argv[2]).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
