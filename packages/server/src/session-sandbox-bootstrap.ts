/**
 * First-launch provider state for a project-write sandbox: the private
 * Claude or Codex config a sandbox starts from. A limited user with a view
 * (limited-user-view.ts) starts from their own template instead of the
 * host's settings, MCP servers and project list.
 */

import {
  constants as fsConstants,
  chmod,
  copyFile,
  cp,
  lstat,
  mkdir,
  realpath,
  stat,
} from "node:fs/promises";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import type { ProviderName } from "@yep-anywhere/shared";
import { getDefaultCodexHomeDir } from "./projects/codex-scanner.js";

function hasErrorCode(error: unknown, code: string): boolean {
  return (
    error !== null &&
    typeof error === "object" &&
    "code" in error &&
    error.code === code
  );
}

async function copyBootstrapEntry(
  sourceRoot: string,
  destinationRoot: string,
  entry: string,
): Promise<void> {
  const source = join(sourceRoot, entry);
  const destination = join(destinationRoot, entry);
  try {
    await lstat(source);
  } catch (error) {
    if (hasErrorCode(error, "ENOENT")) return;
    throw error;
  }
  await mkdir(dirname(destination), { recursive: true, mode: 0o700 });
  // cp anchors relative links to the source path's parent. Canonicalize that
  // parent first: a symlinked harness home can have a different real parent.
  const canonicalSource = join(
    await realpath(dirname(source)),
    basename(source),
  );
  await cp(canonicalSource, destination, {
    recursive: true,
    force: false,
    errorOnExist: false,
    preserveTimestamps: true,
    dereference: false,
    verbatimSymlinks: false,
    mode: fsConstants.COPYFILE_FICLONE,
    // Plugin caches hold `.in_use/<pid>` markers that live host processes add
    // and delete; they describe the host, and copying them races their removal.
    filter: (path) => basename(path) !== HOST_PROCESS_MARKER_DIRECTORY,
  });
}

const HOST_PROCESS_MARKER_DIRECTORY = ".in_use";

export async function bootstrapProviderState(options: {
  provider: ProviderName;
  providerStateDir: string;
  privateClaudeJson: string;
  /** A limited user's own Claude settings instead of the host's. */
  claudeTemplateDir?: string;
  /** A limited user's own Codex home instead of the host's. */
  codexTemplateDir?: string;
}): Promise<void> {
  const marker = join(
    dirname(options.providerStateDir),
    `.ya-${options.provider === "codex" ? "codex" : "claude"}-sandbox-initialized`,
  );
  try {
    await stat(marker);
    return;
  } catch (error) {
    if (!hasErrorCode(error, "ENOENT")) throw error;
  }

  if (options.provider === "codex") {
    // A view user gets their own Codex home: never the host's auth.json.
    const source = options.codexTemplateDir ?? getDefaultCodexHomeDir();
    const entries = options.codexTemplateDir
      ? ["config.toml", "AGENTS.md", "skills"]
      : [
          "auth.json",
          "config.toml",
          "models_cache.json",
          "plugins",
          "rules",
          "skills",
        ];
    for (const entry of entries) {
      await copyBootstrapEntry(source, options.providerStateDir, entry);
    }
  } else {
    // .credentials.json is shared, not copied: see sharedClaudeCredentials.
    const source = options.claudeTemplateDir ?? hostClaudeConfigDir();
    const entries = options.claudeTemplateDir
      ? ["settings.json", "plugins", "skills", "CLAUDE.md"]
      : ["settings.json", "plugins", "skills"];
    for (const entry of entries) {
      await copyBootstrapEntry(source, options.providerStateDir, entry);
    }
    // A view user must not inherit the host's MCP servers and project list.
    const hostClaudeJson = options.claudeTemplateDir
      ? join(options.claudeTemplateDir, "claude.json")
      : join(homedir(), ".claude.json");
    try {
      await copyFile(
        hostClaudeJson,
        options.privateClaudeJson,
        fsConstants.COPYFILE_FICLONE,
      );
    } catch (error) {
      if (!hasErrorCode(error, "ENOENT")) throw error;
      await writeEmptyFile(options.privateClaudeJson);
    }
    await chmod(options.privateClaudeJson, 0o600);
  }

  await writeEmptyFile(marker);
  await chmod(marker, 0o600);
}

export function hostClaudeConfigDir(): string {
  return process.env.CLAUDE_CONFIG_DIR ?? join(homedir(), ".claude");
}

export async function writeEmptyFile(destination: string): Promise<void> {
  await copyFile("/dev/null", destination);
}
