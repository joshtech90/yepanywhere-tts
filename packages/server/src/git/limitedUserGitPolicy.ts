import { lstatSync, readFileSync, realpathSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { getDataDir } from "../config.js";
import {
  LIMITED_USER_VIEWS_FILE,
  loadLimitedUserViews,
  readOptionalJsonObject,
} from "../limited-user-view.js";
import { getLogger } from "../logging/logger.js";
import { limitedDetachedProjectPath } from "../projects/paths.js";
import { expandHomePath } from "../utils/expandHomePath.js";

interface LimitedAccount {
  projectRoot?: string;
  joinProjects?: string[];
  newSessionProjects?: string[];
  pathGrants?: { level: string; path: string }[];
}

let scopeCache:
  | { dataDir: string; stamp: string | undefined; roots: string[] | null }
  | undefined;
// Retain one path per failed checkout inspection until restart.
const warnedPaths = new Set<string>();

function missing(error: unknown): boolean {
  const code = (error as NodeJS.ErrnoException).code;
  return code === "ENOENT" || code === "ENOTDIR";
}

function onDisk(path: string): string {
  try {
    return realpathSync.native(path);
  } catch (error) {
    const parent = dirname(path);
    if (!missing(error) || parent === path) throw error;
    return join(onDisk(parent), relative(parent, path));
  }
}

function within(root: string, path: string): boolean {
  const suffix = relative(root, path);
  return (
    suffix !== ".." && !suffix.startsWith(`..${sep}`) && !isAbsolute(suffix)
  );
}

function strings(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : [];
}

function readScopes(dataDir: string, accountsFile: string): string[] {
  const roots = loadLimitedUserViews(dataDir).flatMap(({ view, projects }) => [
    ...view.schreiben,
    ...projects,
  ]);
  const { users = {} } = readOptionalJsonObject(accountsFile);
  if (!users || typeof users !== "object" || Array.isArray(users)) {
    throw new Error("Invalid limited users");
  }
  for (const [username, account] of Object.entries(
    users as Record<string, LimitedAccount>,
  )) {
    if (!account || typeof account !== "object" || Array.isArray(account)) {
      throw new Error("Invalid limited user");
    }
    roots.push(limitedDetachedProjectPath(username));
    if (typeof account.projectRoot === "string") {
      roots.push(expandHomePath(account.projectRoot.trim()));
    }
    // Both starting and joining a sandboxed session allow writes to its project.
    for (const id of [
      ...strings(account.newSessionProjects),
      ...strings(account.joinProjects),
    ]) {
      roots.push(Buffer.from(id, "base64url").toString("utf8"));
    }
    for (const grant of account.pathGrants ?? []) {
      if (grant.level === "new-session" || grant.level === "join") {
        roots.push(expandHomePath(grant.path.trim()));
      }
    }
  }
  return [...new Set(roots.filter(isAbsolute).map((root) => resolve(root)))];
}

function scopes(dataDir: string): string[] | null {
  const accountsFile = join(dataDir, "limited-users.json");
  let stamp: string | undefined;
  try {
    stamp = [join(dataDir, LIMITED_USER_VIEWS_FILE), accountsFile]
      .map((file) => {
        const info = statSync(file, { throwIfNoEntry: false });
        return info ? `${info.mtimeMs}:${info.size}` : "missing";
      })
      .join("/");
    if (scopeCache?.dataDir === dataDir && scopeCache.stamp === stamp) {
      return scopeCache.roots;
    }

    const roots = readScopes(dataDir, accountsFile);
    scopeCache = { dataDir, stamp, roots };
    return roots;
  } catch {
    const alreadyWarned =
      scopeCache?.dataDir === dataDir && scopeCache.stamp === stamp;
    scopeCache = { dataDir, stamp, roots: null };
    if (!alreadyWarned) {
      getLogger().warn(
        "Host Git disabled: could not read limited-users.json or limited-user-views.json",
      );
    }
    return null;
  }
}

function readPathFile(file: string): string | undefined {
  try {
    if (statSync(file).isFile()) {
      return readFileSync(file, "utf8").replace(/[\r\n]+$/, "");
    }
  } catch (error) {
    if (!missing(error)) throw error;
  }
  return undefined;
}

function absoluteGitPath(directory: string, target: string): string {
  // Keep ".." until realpath resolves intervening symbolic links.
  return isAbsolute(target) ? target : `${directory}${sep}${target}`;
}

/** Returns the working directory to pass to Git, or null for a denied checkout. */
export function hostGitDirectory(cwd: string): string | null {
  try {
    const configuredRoots = scopes(getDataDir());
    if (configuredRoots === null) return null;
    if (!configuredRoots.length) return cwd;
    // A configured alias can change target without either settings file changing.
    const roots = configuredRoots.map(onDisk);
    const requested = resolve(cwd);
    const physical = realpathSync.native(cwd);
    const writable = (path: string, includeChildren = false) =>
      roots.some(
        (root) => within(root, path) || (includeChildren && within(path, root)),
      );
    if (
      configuredRoots.some((root) => within(root, requested)) ||
      writable(physical)
    )
      return null;

    // Git can discover an enclosing checkout or follow indirect metadata.
    for (let dir = physical; ; dir = dirname(dir)) {
      const dotGit = join(dir, ".git");
      const entry = lstatSync(dotGit, { throwIfNoEntry: false });
      if (entry) {
        if (writable(dir, true)) return null;
        const gitDirEntry = realpathSync.native(dotGit);
        if (writable(gitDirEntry, true)) return null;
        const gitFileTarget = readPathFile(gitDirEntry);
        let gitDir = gitDirEntry;
        if (gitFileTarget?.startsWith("gitdir: ")) {
          gitDir = realpathSync.native(
            absoluteGitPath(dir, gitFileTarget.slice(8)),
          );
          if (writable(gitDir, true)) return null;
        }

        const commonFile = join(gitDir, "commondir");
        if (writable(onDisk(commonFile))) return null;
        const common = readPathFile(commonFile);
        if (common) {
          const commonDir = realpathSync.native(
            absoluteGitPath(gitDir, common),
          );
          if (writable(commonDir, true)) return null;
        }
      }
      // Check every ancestor in case Git skips an invalid .git directory.
      if (dirname(dir) === dir) break;
    }
    return physical;
  } catch (error) {
    if (!warnedPaths.has(cwd)) {
      warnedPaths.add(cwd);
      getLogger().warn(
        { path: cwd, err: error },
        "Host Git disabled: could not inspect checkout",
      );
    }
    return null;
  }
}
