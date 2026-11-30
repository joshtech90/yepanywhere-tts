import { type ChildProcess, spawn } from "node:child_process";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { expect, it, vi } from "vitest";
import { buildEffectiveAgentContext } from "@yep-anywhere/shared";
import { injectResumedCodexLaunchInstructions } from "../../../src/sdk/providers/codex-launch-instructions.js";
import { CodexAppServerClient } from "../../../src/sdk/providers/codex-app-server-client.js";
import { log } from "../../../src/sdk/providers/codex-log.js";

vi.mock("node:child_process", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:child_process")>()),
  spawn: vi.fn(),
}));

it("preserves multibyte text split across Codex stdout and stderr chunks", async () => {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const child = Object.assign(new EventEmitter(), { stdout, stderr });
  vi.mocked(spawn).mockReturnValueOnce(child as unknown as ChildProcess);

  const client = new CodexAppServerClient("unused-codex", ".", {});
  const observer = vi.fn();
  const debug = vi.spyOn(log, "debug").mockImplementation(() => {});
  client.setNotificationObserver(observer);
  try {
    const connected = client.connect();
    child.emit("spawn");
    await connected;

    const notification = {
      method: "item/agentMessage/delta",
      params: { delta: "a😀\u2028b" },
    };
    const bytes = Buffer.from(`${JSON.stringify(notification)}\n`);
    const split = bytes.indexOf(Buffer.from("😀")) + 1;

    stdout.write(bytes.subarray(0, split));
    expect(observer).not.toHaveBeenCalled();
    stdout.write(bytes.subarray(split));

    await vi.waitFor(() =>
      expect(observer).toHaveBeenCalledExactlyOnceWith(notification),
    );

    const errorText = Buffer.from("😀 diagnostic\n");
    stderr.write(errorText.subarray(0, 1));
    stderr.write(errorText.subarray(1));
    await vi.waitFor(() =>
      expect(debug).toHaveBeenCalledExactlyOnceWith(
        { stderr: "😀 diagnostic" },
        "codex app-server stderr",
      ),
    );
  } finally {
    stdout.destroy();
    stderr.destroy();
    debug.mockRestore();
    await client.close();
  }
});

it("abandons an optional RPC and ignores its late response without disturbing the next request", async () => {
  const stdout = new PassThrough();
  const stderr = new PassThrough();
  const stdin = new PassThrough();
  const child = Object.assign(new EventEmitter(), { stdout, stderr, stdin });
  vi.mocked(spawn).mockReturnValueOnce(child as unknown as ChildProcess);

  const client = new CodexAppServerClient("unused-codex", ".", {});
  try {
    const connected = client.connect();
    child.emit("spawn");
    await connected;

    const deadline = new AbortController();
    const optional = client.request("config/read", {}, deadline.signal);
    const rejected = expect(optional).rejects.toThrow("optional RPC deadline");
    deadline.abort(new Error("optional RPC deadline"));
    await rejected;

    const next = client.request("thread/read");
    stdout.write('{"jsonrpc":"2.0","id":1,"result":{"late":true}}\n');
    stdout.write('{"jsonrpc":"2.0","id":2,"result":{"thread":"current"}}\n');
    await expect(next).resolves.toEqual({ thread: "current" });
  } finally {
    stdout.destroy();
    stderr.destroy();
    stdin.destroy();
    await client.close();
  }
});

it("lets a cold resume proceed if the optional Cockpit opt-in is rejected", async () => {
  const request = vi.fn().mockRejectedValue(new Error("unsupported method"));
  const warn = vi.spyOn(log, "warn").mockImplementation(() => {});
  try {
    await injectResumedCodexLaunchInstructions(
      { request } as unknown as CodexAppServerClient,
      {
        cwd: "/fixture",
        resumeSessionId: "thread-1",
        globalInstructions: buildEffectiveAgentContext({
          hints: { cockpitVisualizations: true },
        }),
      },
      "thread-1",
    );
    expect(warn).toHaveBeenCalledWith(
      { threadId: "thread-1" },
      expect.stringContaining("could not refresh"),
    );
  } finally {
    warn.mockRestore();
  }
});

it("refuses to resume if Codex times out applying the user's opt-out", async () => {
  const deadline = new AbortController();
  const timeout = vi
    .spyOn(AbortSignal, "timeout")
    .mockReturnValue(deadline.signal);
  const request = vi.fn(
    (_method, _params, signal: AbortSignal) =>
      new Promise((_resolve, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason), {
          once: true,
        });
      }),
  );
  try {
    const resume = injectResumedCodexLaunchInstructions(
      { request } as unknown as CodexAppServerClient,
      {
        cwd: "/fixture",
        resumeSessionId: "thread-1",
        globalInstructions: buildEffectiveAgentContext({
          hints: { cockpitVisualizations: false },
        }),
      },
      "thread-1",
    );
    const refused = expect(resume).rejects.toThrow(
      "Codex could not apply the disabled Cockpit visualization setting",
    );
    expect(timeout).toHaveBeenCalledWith(2000);
    deadline.abort(new DOMException("Timed out", "TimeoutError"));
    await refused;
  } finally {
    timeout.mockRestore();
  }
});
