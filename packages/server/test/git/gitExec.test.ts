import { afterEach, describe, expect, it, vi } from "vitest";
import { PassThrough } from "node:stream";
import { mkdtemp, mkdir, rm, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

type ExecFileCallback = (
  error: Error | null,
  stdout?: string,
  stderr?: string,
) => void;

const execFileMock = vi.hoisted(() => vi.fn());

vi.mock("node:child_process", async () => {
  const actual =
    await vi.importActual<typeof import("node:child_process")>(
      "node:child_process",
    );
  return {
    ...actual,
    execFile: execFileMock,
  };
});

describe("Git execution", () => {
  it.each([
    [
      null,
      "SIGTERM",
      "Git operation timed out after 60 seconds.\npartial progress",
    ],
    ["ERR_CHILD_PROCESS_STDIO_MAXBUFFER", "SIGTERM", "partial progress"],
    [128, null, "partial progress"],
  ])(
    "distinguishes timeout from failure %s / %s",
    async (code, signal, stderr) => {
      execFileMock.mockImplementation(
        (
          _command: string,
          _args: string[],
          _options: unknown,
          callback: ExecFileCallback,
        ) => {
          callback(
            Object.assign(new Error("Command failed"), {
              code,
              signal,
              killed: true,
            }),
            "",
            "partial progress",
          );
          return { stdin: new PassThrough() };
        },
      );
      const { runGit } = await import("../../src/git/gitExec.js");
      await expect(
        runGit("/project", ["push"], { timeout: 60_000 }),
      ).rejects.toMatchObject({ stderr });
    },
  );

  it("preserves captured output on command failures", async () => {
    execFileMock.mockImplementation(
      (
        _command: string,
        _args: string[],
        _options: unknown,
        callback: ExecFileCallback,
      ) => {
        callback(new Error("git failed"), "partial output", "fatal detail");
        return { stdin: new PassThrough() };
      },
    );
    const { runGit } = await import("../../src/git/gitExec.js");
    await expect(runGit("/project", ["status"])).rejects.toMatchObject({
      stdout: "partial output",
      stderr: "fatal detail",
    });
  });
  it("passes NUL-delimited path input directly to Git stdin", async () => {
    const stdin = new PassThrough();
    const chunks: Buffer[] = [];
    stdin.on("data", (chunk: Buffer) => chunks.push(chunk));
    execFileMock.mockImplementation(
      (
        _command: string,
        _args: string[],
        _options: unknown,
        callback: ExecFileCallback,
      ) => {
        stdin.on("finish", () => callback(null, "ignored\0", ""));
        return { stdin };
      },
    );
    const { runGit } = await import("../../src/git/gitExec.js");
    const input = "space name\0雪.txt\0";
    const result = await runGit("/project", ["check-ignore", "-z", "--stdin"], {
      input,
    });
    expect(Buffer.concat(chunks).toString()).toBe(input);
    expect(result.stdout).toBe("ignored\0");
  });
  afterEach(() => {
    execFileMock.mockReset();
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it("denies host Git in a limited user's private No project directory", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "ya-git-detached-"));
    try {
      vi.stubEnv("YEP_DATA_DIR", dataDir);
      const { limitedDetachedProjectPath } = await import(
        "../../src/projects/paths.js"
      );
      const directory = limitedDetachedProjectPath("guest");
      await mkdir(directory, { recursive: true });
      await writeFile(
        join(dataDir, "limited-users.json"),
        JSON.stringify({ users: { guest: { allowNoProjectSessions: true } } }),
      );
      const { runGit } = await import("../../src/git/gitExec.js");
      await expect(runGit(directory, ["status"])).rejects.toMatchObject({
        code: 128,
      });
      expect(execFileMock).not.toHaveBeenCalled();
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  it.each(["gitfile", "commondir"])(
    "starts no Git process when %s points into a writable directory",
    async (link) => {
      const root = await mkdtemp(join(tmpdir(), "ya-git-metadata-"));
      try {
        const project = join(root, "project");
        const writable = join(root, "writable");
        await mkdir(writable);
        const dotGit = join(project, ".git");
        if (link === "gitfile") {
          await mkdir(project);
          await writeFile(dotGit, "gitdir: ../writable\n");
        } else {
          await mkdir(dotGit, { recursive: true });
          await writeFile(join(dotGit, "commondir"), "../../writable\n");
        }
        await writeFile(
          join(root, "limited-user-views.json"),
          JSON.stringify({ guest: { schreiben: [writable] } }),
        );
        vi.stubEnv("YEP_DATA_DIR", root);

        const { runGit } = await import("../../src/git/gitExec.js");
        await expect(runGit(project, ["status"])).rejects.toMatchObject({
          code: 128,
        });
        expect(execFileMock).not.toHaveBeenCalled();
      } finally {
        await rm(root, { recursive: true, force: true });
      }
    },
  );

  it.each(["limited-users.json", "limited-user-views.json"])(
    "denies Git and warns once for broken %s, then recovers after a repair",
    async (name) => {
      const dataDir = await mkdtemp(join(tmpdir(), "ya-git-config-"));
      try {
        vi.stubEnv("YEP_DATA_DIR", dataDir);
        const config = join(dataDir, name);
        const mtime = new Date("2026-01-01T00:00:00Z");
        const writeConfig = async (value: string, modifiedAt = mtime) => {
          await writeFile(config, value);
          await utimes(config, modifiedAt, modifiedAt);
        };
        await writeConfig("{");
        const { getLogger } = await import("../../src/logging/logger.js");
        const warn = vi.spyOn(getLogger(), "warn").mockImplementation(() => {});
        const { hostGitDirectory } = await import("../../src/git/gitExec.js");
        expect(hostGitDirectory(dataDir)).toBeNull();
        expect(hostGitDirectory(dataDir)).toBeNull();
        expect(warn).toHaveBeenCalledTimes(1);

        await writeConfig("{}");
        expect(hostGitDirectory(dataDir)).toBe(dataDir);

        await writeConfig("{ ", new Date(mtime.getTime() + 1000));
        expect(hostGitDirectory(dataDir)).toBeNull();
        expect(warn).toHaveBeenCalledTimes(2);
      } finally {
        await rm(dataDir, { recursive: true, force: true });
      }
    },
  );

  it("warns once when a checkout cannot be inspected", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "ya-git-inspection-"));
    try {
      vi.stubEnv("YEP_DATA_DIR", dataDir);
      await writeFile(
        join(dataDir, "limited-users.json"),
        JSON.stringify({ users: { guest: {} } }),
      );
      const { getLogger } = await import("../../src/logging/logger.js");
      const warn = vi.spyOn(getLogger(), "warn").mockImplementation(() => {});
      const { hostGitDirectory } = await import("../../src/git/gitExec.js");
      const missing = join(dataDir, "missing");
      expect(hostGitDirectory(missing)).toBeNull();
      expect(hostGitDirectory(missing)).toBeNull();
      expect(hostGitDirectory(dataDir)).toBeTruthy();
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  it("starts no Git process for a limited user's writable checkout", async () => {
    const dataDir = await mkdtemp(join(tmpdir(), "ya-git-writable-"));
    const project = join(dataDir, "project");
    try {
      await mkdir(join(project, ".git"), { recursive: true });
      await writeFile(
        join(dataDir, "limited-user-views.json"),
        JSON.stringify({ guest: { schreiben: [project] } }),
      );
      vi.stubEnv("YEP_DATA_DIR", dataDir);

      const { runGit, runGitBytes } = await import("../../src/git/gitExec.js");
      await expect(runGit(project, ["status"])).rejects.toMatchObject({
        code: 128,
      });
      await expect(
        runGitBytes(project, ["show", "HEAD:file"]),
      ).rejects.toMatchObject({ code: 128 });
      expect(execFileMock).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllEnvs();
      await rm(dataDir, { recursive: true, force: true });
    }
  });

  it("applies the process-wide invariants to text and binary commands", async () => {
    execFileMock.mockImplementation(
      (
        _command: string,
        _args: string[],
        _options: unknown,
        callback: ExecFileCallback,
      ) => callback(null, "", ""),
    );
    const { buildGitProcessArgs, runGit, runGitBytes } = await import(
      "../../src/git/gitExec.js"
    );

    const invariants = [
      "--no-optional-locks",
      "-c",
      "core.fsmonitor=false",
      "-c",
      "log.showSignature=false",
    ];
    const noHooks = ["-c", "core.hooksPath=/dev/null"];
    expect(buildGitProcessArgs(["clone", "source", "destination"])).toEqual([
      ...invariants,
      ...noHooks,
      "clone",
      "source",
      "destination",
    ]);

    await runGit("/project", ["status", "--porcelain=v2"]);
    await runGitBytes("/project", ["show", "HEAD:file"]);
    await runGit("/project", ["push"], { allowRepoHooks: true });

    expect(execFileMock).toHaveBeenNthCalledWith(
      1,
      "git",
      [...invariants, ...noHooks, "-C", "/project", "status", "--porcelain=v2"],
      expect.any(Object),
      expect.any(Function),
    );
    expect(execFileMock).toHaveBeenNthCalledWith(
      2,
      "git",
      [...invariants, ...noHooks, "-C", "/project", "show", "HEAD:file"],
      expect.any(Object),
      expect.any(Function),
    );
    expect(execFileMock).toHaveBeenNthCalledWith(
      3,
      "git",
      [...invariants, "-C", "/project", "push"],
      expect.any(Object),
      expect.any(Function),
    );
  });
});
