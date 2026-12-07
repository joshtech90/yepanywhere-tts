/**
 * Per-user filesystem view for sandboxed sessions of a limited user.
 *
 * The project-write sandbox keeps the whole host readable. A view narrows
 * that for one limited user: the home directory is replaced by an empty
 * tmpfs, and only the listed paths come back, read-only (`lesen`) or
 * writable (`schreiben`). `verbergen` masks paths inside those again.
 * The file is optional and maintained by the superuser:
 *
 *   <YA data dir>/limited-user-views.json
 *   { "<username>": { "lesen": [...], "schreiben": [...],
 *                     "schuetzen": [...], "verbergen": [...],
 *                     "projekte": [...], "claudeVorlage": "~/dir",
 *                     "codexVorlage": "~/dir", "ports": [2461] } }
 *
 * `projekte` binds the view to those project directories as well: every
 * sandboxed process there (resumed or forked sessions, project apps,
 * template setup) gets it, whoever or whatever starts it.
 *
 * `schuetzen` mounts existing paths inside writable ones read-only.
 *
 * `ports` lets the firewalled sandbox reach these host loopback ports, and
 * only these (session-sandbox-host-ports.mjs).
 *
 * A user without an entry keeps the plain sandbox. A present but invalid
 * entry refuses the launch rather than falling back to the wider view.
 */

import { readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { expandHomePath } from "./utils/expandHomePath.js";

export interface LimitedUserView {
  lesen: string[];
  schreiben: string[];
  schuetzen: string[];
  verbergen: string[];
  /** Replaces the host's Claude settings, skills and CLAUDE.md for this user. */
  claudeVorlage?: string;
  /** Replaces the host's Codex home (config.toml, AGENTS.md, skills). */
  codexVorlage?: string;
  /** Host loopback ports the firewalled sandbox may reach. */
  ports: number[];
}

export const LIMITED_USER_VIEWS_FILE = "limited-user-views.json";

/** The YA install itself must stay readable for in-sandbox helpers. */
const YA_INSTALL_ROOT = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "..",
);

function pathList(value: unknown, field: string, username: string): string[] {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.some((item) => typeof item !== "string")) {
    throw new Error(
      `Limited user view for ${username}: ${field} must be a list of paths.`,
    );
  }
  return value.map((item) => checkedPath(item, field, username));
}

function checkedPath(raw: string, field: string, username: string): string {
  const path = normalize(expandHomePath(raw.trim()));
  if (!isAbsolute(path) || path === "/") {
    throw new Error(
      `Limited user view for ${username}: ${field} entry "${raw}" is not an absolute path.`,
    );
  }
  return path.replace(/\/+$/, "");
}

/**
 * Reads the view of one user from `<dataDir>/limited-user-views.json`.
 * Returns undefined when the file or the user's entry is absent.
 */
export function loadLimitedUserView(
  dataDir: string,
  username: string | undefined,
  projectPath?: string,
): LimitedUserView | undefined {
  const entries = loadLimitedUserViews(dataDir).map(
    ({ projects, ...entry }) => ({
      ...entry,
      projects: projects.map((root) =>
        existingKind(root) ? realpathSync(root) : root,
      ),
    }),
  );
  // A project binding wins over the user name: it holds for every process
  // in that project, whoever starts it.
  const inProject = entries.find(
    ({ projects }) =>
      projectPath !== undefined &&
      projects.some(
        (root) => projectPath === root || projectPath.startsWith(`${root}/`),
      ),
  );
  return (inProject ?? entries.find(({ name }) => name === username))?.view;
}

export function loadLimitedUserViews(dataDir: string): Array<{
  name: string;
  view: LimitedUserView;
  projects: string[];
}> {
  const all = readOptionalJsonObject(resolve(dataDir, LIMITED_USER_VIEWS_FILE));
  return Object.entries(all).map(([name, entry]) => {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
      throw new Error(`Limited user view for ${name} must be an object.`);
    }
    const unknown = Object.keys(entry).filter((key) => !FIELDS.has(key));
    if (unknown.length) {
      throw new Error(
        `Limited user view for ${name}: unknown field ${unknown.join(", ")}.`,
      );
    }
    const record = entry as Record<string, unknown>;
    const projects = pathList(record.projekte, "projekte", name);
    return { name, view: parseView(record, name), projects };
  });
}

export function readOptionalJsonObject(path: string): Record<string, unknown> {
  let text: string;
  try {
    text = readFileSync(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return {};
    throw error;
  }
  const data = JSON.parse(text);
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    throw new Error(`${path} must be a JSON object.`);
  }
  return data;
}

const FIELDS = new Set([
  "lesen",
  "schreiben",
  "schuetzen",
  "verbergen",
  "projekte",
  "claudeVorlage",
  "codexVorlage",
  "ports",
]);

function parseView(
  entry: Record<string, unknown>,
  username: string,
): LimitedUserView {
  const view: LimitedUserView = {
    lesen: pathList(entry.lesen, "lesen", username),
    schreiben: pathList(entry.schreiben, "schreiben", username),
    schuetzen: pathList(entry.schuetzen, "schuetzen", username),
    verbergen: pathList(entry.verbergen, "verbergen", username),
    ports: portList(entry.ports, username),
  };
  for (const field of ["claudeVorlage", "codexVorlage"] as const) {
    const value = entry[field];
    if (value === undefined) continue;
    if (typeof value !== "string") {
      throw new Error(
        `Limited user view for ${username}: ${field} must be a path.`,
      );
    }
    view[field] = checkedPath(value, field, username);
  }
  const home = normalize(homedir());
  if (view.schreiben.some((path) => path === home)) {
    throw new Error(
      `Limited user view for ${username}: the home directory cannot be writable.`,
    );
  }
  return view;
}

function portList(value: unknown, username: string): number[] {
  if (value === undefined) return [];
  if (
    !Array.isArray(value) ||
    value.length > 16 ||
    value.some((port) => !Number.isInteger(port) || port < 1 || port > 65535)
  ) {
    throw new Error(
      `Limited user view for ${username}: ports must be up to 16 port numbers.`,
    );
  }
  return [...new Set(value as number[])];
}

/** Only a path that does not exist is skipped; any other error refuses. */
function existingKind(path: string): "dir" | "file" | undefined {
  try {
    return statSync(path).isDirectory() ? "dir" : "file";
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new Error(`Limited user view cannot check ${path}`, {
      cause: error,
    });
  }
}

const byDepth = (a: string, b: string) =>
  a.split("/").length - b.split("/").length || a.localeCompare(b);

/**
 * Bubblewrap arguments for a view. `hide` goes right after the root bind
 * and before every other bind, so the sandbox's own state, temp and project
 * mounts land on top of the emptied home. `mask` goes last, after the
 * project bind, so protected and masked paths hold inside the project too.
 * Missing paths are skipped: a listed project that does not exist yet must
 * not block every launch.
 */
export function buildLimitedUserViewArgs(view: LimitedUserView): {
  hide: string[];
  mask: string[];
} {
  const home = normalize(homedir());
  const hide = ["--tmpfs", home];
  const readable = [...view.lesen];
  if (YA_INSTALL_ROOT.startsWith(`${home}/`)) readable.push(YA_INSTALL_ROOT);
  for (const path of [...new Set(readable)].sort(byDepth)) {
    if (existingKind(path)) hide.push("--ro-bind", path, path);
  }
  for (const path of [...new Set(view.schreiben)].sort(byDepth)) {
    if (existingKind(path)) hide.push("--bind", path, path);
  }
  const mask: string[] = [];
  for (const path of [...new Set(view.schuetzen)].sort(byDepth)) {
    if (existingKind(path)) mask.push("--ro-bind", path, path);
  }
  for (const path of [...new Set(view.verbergen)].sort(byDepth)) {
    const kind = existingKind(path);
    if (kind === "dir") mask.push("--tmpfs", path);
    else if (kind === "file") mask.push("--ro-bind", "/dev/null", path);
  }
  return { hide, mask };
}
