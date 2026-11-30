import { EventEmitter } from "node:events";
import { createConnection, type Socket } from "node:net";
import { afterEach, expect, it, vi } from "vitest";
import {
  closeProviderRuntimeHostRegistration,
  initializeProviderRuntimeHost,
  startHostedProviderSession,
} from "../../../src/sdk/providers/provider-runtime-host.js";

vi.mock("node:net", async (importOriginal) => ({
  ...(await importOriginal<typeof import("node:net")>()),
  createConnection: vi.fn(),
}));

afterEach(() => {
  closeProviderRuntimeHostRegistration();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

it("rejects a retained-only Codex OSS resume when the worker was launched with full access", async () => {
  const ops: string[] = [];
  vi.stubEnv("YEP_PROVIDER_RUNTIME_SOCKET", "test/host.sock");
  vi.stubEnv("YEP_PROVIDER_RUNTIME_TOKEN", "test-token");
  vi.stubEnv("YEP_SERVER_GENERATION", "replacement-server");
  vi.mocked(createConnection).mockImplementation((path) => {
    if (path !== "test/host.sock") throw new Error("Unexpected worker attach");
    const events = new EventEmitter();
    const socket = Object.assign(events, {
      setEncoding: () => {},
      destroy: () => events.emit("close"),
      write: (line: string) => {
        const { id, op, protocolVersion, sessionId } = JSON.parse(line);
        ops.push(op);
        const result =
          op === "registerServer"
            ? { protocolVersion }
            : {
                runtimeId: "retained-worker",
                sessionId,
                providerName: "codex-oss",
                socketPath: "test/worker.sock",
                reattach: { permissionMode: "bypassPermissions" },
              };
        events.emit("data", `${JSON.stringify({ id, ok: true, result })}\n`);
      },
    });
    queueMicrotask(() => events.emit("connect"));
    return socket as unknown as Socket;
  });

  expect(await initializeProviderRuntimeHost()).toBe(true);
  await expect(
    startHostedProviderSession(
      "codex-oss",
      {
        cwd: "/tmp/project",
        resumeSessionId: "retained-session",
        retainedRuntimeOnly: true,
        permissionMode: "default",
      },
      {},
    ),
  ).rejects.toThrow(
    "Retained continuation cannot replace a worker with different launch permission mode",
  );
  expect(ops).toEqual(["registerServer", "claim"]);
});
