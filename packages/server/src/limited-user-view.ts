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
 *                     "claudeVorlage": "~/dir" } }
 *
 * `schuetzen` makes paths inside writable ones read-only again, for
 * anything a host-side process later executes (a project's `.git`).
 *
 * A user without an entry keeps the plain sandbox. A present but invalid
 * entry refuses the launch rather than falling back to the wider view.
 */

import { readFileSync, statSync } from "node:fs";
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
): LimitedUserView | undefined {
  if (!username) return undefined;
  let text: string;
  try {
    text = readFileSync(resolve(dataDir, LIMITED_USER_VIEWS_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  const all = JSON.parse(text) as Record<string, unknown>;
  if (!all || typeof all !== "object" || Array.isArray(all)) {
    throw new Error(`${LIMITED_USER_VIEWS_FILE} must be a JSON object.`);
  }
  if (!Object.hasOwn(all, username)) return undefined;
  const entry = all[username] as Record<string, unknown> | null;
  if (!entry || typeof entry !== "object" || Array.isArray(entry)) {
    throw new Error(`Limited user view for ${username} must be an object.`);
  }
  const view: LimitedUserView = {
    lesen: pathList(entry.lesen, "lesen", username),
    schreiben: pathList(entry.schreiben, "schreiben", username),
    schuetzen: pathList(entry.schuetzen, "schuetzen", username),
    verbergen: pathList(entry.verbergen, "verbergen", username),
  };
  if (entry.claudeVorlage !== undefined) {
    if (typeof entry.claudeVorlage !== "string") {
      throw new Error(
        `Limited user view for ${username}: claudeVorlage must be a path.`,
      );
    }
    view.claudeVorlage = checkedPath(
      entry.claudeVorlage,
      "claudeVorlage",
      username,
    );
  }
  const home = normalize(homedir());
  if (view.schreiben.some((path) => path === home)) {
    throw new Error(
      `Limited user view for ${username}: the home directory cannot be writable.`,
    );
  }
  return view;
}

function existingKind(path: string): "dir" | "file" | undefined {
  try {
    const info = statSync(path);
    if (info.isDirectory()) return "dir";
    return "file";
  } catch {
    return undefined;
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
