import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { hostGitDirectory } from "./limitedUserGitPolicy.js";

export { hostGitDirectory };

const execFileAsync = promisify(execFile);

/**
 * Prepend before any git subcommand that emits paths (`status`, `diff`, `log`,
 * `ls-files`, `blame`, `diff-tree`) so non-ASCII paths are not octal-escaped.
 */
export const GIT_DECODE_PATHS_ARGS = ["-c", "core.quotePath=false"];

const DEFAULT_MAX_BUFFER = 1024 * 1024;

/**
 * Callers recognise Git failures by their English stderr ("not a git
 * repository"). On a German system Git answers "Kein Git-Repository", every
 * such check missed, and project storage refused non-Git folders. Git's own
 * messages are therefore always requested in English; C.UTF-8 keeps UTF-8
 * paths intact.
 */
function gitProcessEnv(extra?: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return { ...process.env, ...extra, LC_ALL: "C.UTF-8", LANGUAGE: "" };
}

/** Add the process-wide Source Control invariant to arbitrary Git arguments. */
export function buildGitProcessArgs(args: readonly string[]): string[] {
  return ["--no-optional-locks", ...args];
}

/** Build Git arguments scoped to one working tree without optional locks. */
export function buildGitArgs(cwd: string, args: readonly string[]): string[] {
  const directory = hostGitDirectory(cwd);
  if (directory === null) {
    const stderr = "fatal: not a git repository";
    throw Object.assign(new Error(stderr), { code: 128, stderr });
  }
  return buildGitProcessArgs(["-C", directory, ...args]);
}

/**
 * Run `git --no-optional-locks -C <cwd> <args>` and resolve its
 * `{ stdout, stderr }`. The shared git exec primitive disables opportunistic
 * index refreshes and maintenance so observation never briefly locks a
 * project against concurrent user or agent Git work. Explicit mutations still
 * take their required locks. No shell — args are passed as an array, so there
 * is no quoting/injection surface. stdout is NOT trimmed; callers trim as
 * needed.
 *
 * `maxBuffer` defaults to 1 MB (fine for status/diff); pass a larger value for
 * `log`/`blame`/`show` whose output can exceed it.
 */
export async function runGit(
  cwd: string,
  args: readonly string[],
  options?: {
    timeout?: number;
    signal?: AbortSignal;
    disableTerminalPrompt?: boolean;
    maxBuffer?: number;
    input?: string;
    env?: NodeJS.ProcessEnv;
  },
): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolve, reject) => {
    const timeout = options?.timeout ?? 10_000;
    const child = execFile(
      "git",
      buildGitArgs(cwd, args),
      {
        maxBuffer: options?.maxBuffer ?? DEFAULT_MAX_BUFFER,
        timeout,
        signal: options?.signal,
        env: gitProcessEnv({
          ...options?.env,
          ...(options?.disableTerminalPrompt
            ? { GIT_TERMINAL_PROMPT: "0" }
            : {}),
        }),
      },
      (error, stdout, stderr) => {
        if (error) {
          // execFile's timeout otherwise looks like an unexplained command
          // failure. Preserve the bound in the existing stderr/detail channel.
          const timedOut =
            timeout > 0 &&
            error.killed &&
            error.signal === "SIGTERM" &&
            error.code === null;
          reject(
            Object.assign(error, {
              stdout,
              stderr: timedOut
                ? `Git operation timed out after ${timeout / 1000} seconds.\n${stderr}`
                : stderr,
            }),
          );
        } else resolve({ stdout, stderr });
      },
    );
    child.stdin?.on("error", (error: NodeJS.ErrnoException) => {
      if (error.code !== "EPIPE") reject(error);
    });
    child.stdin?.end(options?.input);
  });
}

/**
 * Binary-safe counterpart to {@link runGit}. Use for blob content that must
 * be classified before any UTF-8 decoding replaces malformed bytes.
 */
export async function runGitBytes(
  cwd: string,
  args: readonly string[],
  options?: {
    timeout?: number;
    disableTerminalPrompt?: boolean;
    maxBuffer?: number;
  },
): Promise<{ stdout: Buffer; stderr: Buffer }> {
  return (await execFileAsync("git", buildGitArgs(cwd, args), {
    encoding: "buffer",
    maxBuffer: options?.maxBuffer ?? DEFAULT_MAX_BUFFER,
    timeout: options?.timeout ?? 10_000,
    env: gitProcessEnv(
      options?.disableTerminalPrompt ? { GIT_TERMINAL_PROMPT: "0" } : undefined,
    ),
  })) as unknown as { stdout: Buffer; stderr: Buffer };
}
