import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { afterEach, describe, expect, it, onTestFinished, vi } from "vitest";
import { parseGatewayServices } from "@yep-anywhere/shared";
import type { GatewayService } from "@yep-anywhere/shared";
import { projectTranscriptMessages } from "@yep-anywhere/shared/transcript/messageProjection";
import { SessionMetadataService } from "../../../src/metadata/SessionMetadataService.js";
import { encodeProjectId } from "../../../src/projects/paths.js";
import { ProjectScanner } from "../../../src/projects/scanner.js";
import { createSessionsRoutes } from "../../../src/routes/sessions.js";
import { CodexOSSProvider } from "../../../src/sdk/providers/codex-oss.js";
import { CodexSessionReader } from "../../../src/sessions/codex-reader.js";
import { ClaudeSessionReader } from "../../../src/sessions/reader.js";
import { createSessionLaunchSettings } from "../../../src/sessions/session-launch-settings.js";
import { DiscoverySqliteService } from "../../../src/storage/discovery-sqlite.js";
import { Supervisor } from "../../../src/supervisor/Supervisor.js";
import type { ProviderInstallationCoordinator } from "../../../src/services/ProviderInstallationCoordinator.js";
import { gatewayEffortProbeCache } from "../../../src/services/GatewayEffortProbe.js";
import type { StartSessionOptions } from "../../../src/sdk/providers/types.js";

import type {
  CodexOssGatewayCatalog,
  CodexOssGatewayRoute,
} from "../../../src/sdk/providers/codex-oss-gateway-catalog.js";

type TurnRoute = Omit<CodexOssGatewayRoute, "serviceId"> & {
  serviceId?: string;
};

interface CodexOSSInternals {
  buildFirstTurnArgs(options: StartSessionOptions, route: TurnRoute): string[];
  buildResumeTurnArgs(
    options: StartSessionOptions,
    route: TurnRoute,
    sessionId: string,
  ): string[];
  catalog: CodexOssGatewayCatalog;
  launchGatewayRoute(
    options: StartSessionOptions,
  ): Promise<CodexOssGatewayRoute | null>;
}

class ExposedCodexOSSProvider extends CodexOSSProvider {
  private get internals(): CodexOSSInternals {
    return this as unknown as CodexOSSInternals;
  }

  /**
   * The route a turn uses: the launch-bound one when given, as `runSession`
   * passes it, else what the current catalog says.
   */
  private turnRoute(
    model: string | undefined,
    launched: CodexOssGatewayRoute | null | undefined,
  ): TurnRoute {
    const route =
      launched === undefined
        ? this.internals.catalog.resolveRoute(model)
        : launched;
    return route ?? { modelId: model ?? "" };
  }

  firstTurnArgs(
    model?: string,
    turn: Partial<StartSessionOptions> = {},
    launched?: CodexOssGatewayRoute | null,
  ): string[] {
    return this.internals.buildFirstTurnArgs(
      { model, ...turn } as StartSessionOptions,
      this.turnRoute(model, launched),
    );
  }

  resumeTurnArgs(
    model: string | undefined,
    sessionId: string,
    turn: Partial<StartSessionOptions> = {},
    launched?: CodexOssGatewayRoute | null,
  ): string[] {
    return this.internals.buildResumeTurnArgs(
      { model, ...turn } as StartSessionOptions,
      this.turnRoute(model, launched),
      sessionId,
    );
  }

  launchRoute(
    options: Partial<StartSessionOptions>,
  ): Promise<CodexOssGatewayRoute | null> {
    return this.internals.launchGatewayRoute(options as StartSessionOptions);
  }
}

/** Lets a session start without touching the machine's Codex installation. */
const noInstallation = {
  acquireRuntimeLease: async () => ({ release: async () => {} }),
  getSourceVersion: () => "test",
  withReadLease: async (_family: string, read: () => Promise<unknown>) =>
    read(),
} as unknown as ProviderInstallationCoordinator;

function service(overrides: Partial<GatewayService> = {}): GatewayService {
  return {
    id: "vllm",
    label: "DeepSeek V4 Flash",
    shortName: "vllm",
    url: "http://127.0.0.1:8001",
    enabled: true,
    autoStop: false,
    autoStopAfterSeconds: 0,
    codexEnabled: true,
    codexWireApi: "responses",
    ...overrides,
  };
}

/** The rows a live vLLM server returns, minus the fields Codex ignores. */
function vllmCatalog(ids: string[], maxModelLen = 252_000) {
  return new Response(
    JSON.stringify({
      data: ids.map((id) => ({
        id,
        object: "model",
        owned_by: "vllm",
        max_model_len: maxModelLen,
      })),
    }),
    { status: 200 },
  );
}

async function gatewayResumeFixture() {
  const cwd = await mkdtemp(join(tmpdir(), "codex-oss-model-"));
  const sessionId = "310ed378-49e7-40be-9ab8-0f1d371cd079";
  const codexPath = join(cwd, "codex-cli");
  const argvLog = join(cwd, "argv.log");
  const reader = new CodexSessionReader({ sessionsDir: cwd });
  const owners: Array<{
    storage?: DiscoverySqliteService;
    supervisor: Supervisor;
  }> = [];
  onTestFinished(async () => {
    try {
      for (const { storage, supervisor } of owners) {
        try {
          for (const process of supervisor.getAllProcesses()) {
            await supervisor.abortProcess(process.id);
          }
        } finally {
          storage?.close();
        }
      }
    } finally {
      await reader.close();
      await rm(cwd, { recursive: true, force: true });
    }
  });
  await writeFile(
    codexPath,
    `#!${process.execPath}
const args = process.argv.slice(2);
if (args.includes('--version')) {
  console.log('codex-cli 0.166.0');
} else {
  require('node:fs').appendFileSync(${JSON.stringify(argvLog)}, JSON.stringify(args) + '\\n');
  console.log(JSON.stringify({type: 'thread.started', thread_id: ${JSON.stringify(sessionId)}}));
}
`,
    { mode: 0o755 },
  );
  const services = [
    service({ id: "a", effortLevels: ["low"] }),
    service({ id: "b", url: "http://127.0.0.1:8002", effortLevels: ["low"] }),
  ];
  let aUnavailable = false;
  const fetchCatalog = vi.fn(async (url: string) =>
    url.includes(":8002/")
      ? vllmCatalog(["model", "b::model"])
      : aUnavailable
        ? new Response(null, { status: 503 })
        : vllmCatalog(["model"]),
  );
  vi.stubGlobal("fetch", fetchCatalog);

  return {
    cwd,
    reader,
    services,
    sessionId,
    failCatalogA() {
      aUnavailable = true;
      fetchCatalog.mockClear();
    },
    fetchCatalog,
    async writeRollout(model: string) {
      const timestamp = "2026-11-01T00:00:00Z";
      const entries = [
        {
          type: "session_meta",
          timestamp,
          payload: { id: sessionId, cwd, timestamp, model_provider: "ya_b" },
        },
        { type: "turn_context", timestamp, payload: { cwd, model } },
      ];
      await writeFile(
        join(cwd, `${sessionId}.jsonl`),
        entries.map((entry) => JSON.stringify(entry)).join("\n") + "\n",
      );
    },
    async newOwner(persistLaunchSettings = true) {
      for (const prior of owners) {
        prior.storage?.close();
        prior.storage = undefined;
      }
      const provider = new CodexOSSProvider({
        codexPath,
        installationCoordinator: noInstallation,
      });
      provider.setGatewayServices(services);
      const startSession = vi.spyOn(provider, "startSession");
      const storage = new DiscoverySqliteService({
        dataDir: cwd,
        probeNetworkFilesystem: () => undefined,
      });
      const metadata = new SessionMetadataService({
        dataDir: cwd,
        database: storage.getDatabase(),
      });
      await metadata.initialize();
      const supervisor = new Supervisor({
        provider,
        sessionMetadataService: persistLaunchSettings ? metadata : undefined,
        recoverSessionLaunchSettings: async (id) => ({
          ...(await reader.getRecoveredLaunchSettings(id)),
          gatewayProviderKey: await reader.getGatewayProviderKey(id),
        }),
      });
      owners.push({ storage, supervisor });
      return { metadata, provider, startSession, supervisor };
    },
    async turnArgs(): Promise<string[][]> {
      return (await readFile(argvLog, "utf8"))
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
    },
  };
}

describe("CodexOSS gateway services", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    // The probe cache is process-wide and keyed by endpoint, so one test's
    // answer about 127.0.0.1:8001 would otherwise stand in for the next's.
    gatewayEffortProbeCache.forget();
  });

  it.skipIf(process.platform === "win32").each([
    {
      budget: undefined,
      stubbornChild: false,
      error: "Codex OSS turn timed out after 0.5 seconds",
    },
    {
      budget: undefined,
      stubbornChild: true,
      error: "Codex OSS turn timed out after 0.5 seconds",
    },
    { budget: 2, stubbornChild: false, error: undefined },
  ])(
    "applies the service turn budget ($budget, child $stubbornChild)",
    async ({ budget, stubbornChild, error }) => {
      const cwd = await mkdtemp(join(tmpdir(), "codex-oss-timeout-"));
      onTestFinished(() => rm(cwd, { recursive: true, force: true }));
      const codexPath = join(cwd, "codex-cli");
      const childPidFile = join(cwd, "child-pid");
      await writeFile(
        codexPath,
        `#!${process.execPath}
if (process.argv.includes("--version")) {
  console.log("codex-cli 0.166.0");
} else if (${budget === undefined}) {
  if (${stubbornChild}) {
    const child = require("node:child_process").spawn(
      process.execPath, ["-e", ${JSON.stringify(
        `process.on("SIGTERM", () => {});
         require("node:fs").writeFileSync(${JSON.stringify(childPidFile)}, String(process.pid));
         setTimeout(() => {}, 6000);`,
      )}], {stdio: "ignore"});
    child.unref();
  } else {
    process.on("SIGTERM", () => {});
  }
  console.log(JSON.stringify({type: "thread.started", thread_id: "timeout-test"}));
  setInterval(() => {}, 1000);
} else {
  setTimeout(() => console.log(JSON.stringify({
    type: "item.completed",
    item: {type: "agent_message", id: "answer", text: "The answer is four."},
  })), 700);
}
`,
        { mode: 0o755 },
      );
      const provider = new CodexOSSProvider({
        codexPath,
        timeout: 500,
        installationCoordinator: noInstallation,
      });
      const services = parseGatewayServices([
        service({ codexTurnTimeoutSeconds: budget }),
      ]);
      expect(services).not.toBeNull();
      provider.setGatewayServices(services ?? []);
      const session = await provider.startSession({
        cwd,
        gatewayRoute: { serviceId: "vllm", modelId: "deepseek-v4-flash" },
        initialMessage: { text: "What is two plus two?" },
      });

      let answer: unknown;
      let started = false;
      const errors: Array<{ type: string; error: unknown }> = [];
      for await (const event of session.iterator) {
        if (event.type === "system" && event.subtype === "init") started = true;
        if (event.type === "assistant") answer = event.message?.content;
        if (event.type === "error")
          errors.push({ type: event.type, error: event.error });
        if (event.type === "result") {
          expect(event.error).toBe(error);
          break;
        }
      }
      if (error) expect(started).toBe(true);
      expect(projectTranscriptMessages(errors)).toMatchObject(
        error ? [{ type: "system", subtype: "error", content: error }] : [],
      );
      expect(answer).toBe(error ? undefined : "The answer is four.");
      if (stubbornChild) {
        const pid = Number(await readFile(childPidFile, "utf8"));
        await vi.waitFor(() => {
          const status = spawnSync("ps", ["-o", "stat=", "-p", String(pid)], {
            encoding: "utf8",
          });
          expect(status.error).toBeUndefined();
          const state = status.stdout.trim();
          // An already killed orphan may still be waiting to be reaped.
          expect(state === "" || state.startsWith("Z")).toBe(true);
        });
      }
    },
  );

  it("lists models from a configured endpoint instead of ollama", async () => {
    const fetchMock = vi.fn(async () =>
      vllmCatalog(["deepseek-v4-flash", "deepseek-v4-flash-0731"]),
    );
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service()]);

    // The catalog states no effort vocabulary — no OpenAI-compatible row does —
    // so the levels come from what YA knows about the model family.
    const deepseekEffort = {
      supportsEffort: true,
      supportedEffortLevels: ["low", "high", "max"],
      supportedReasoningEfforts: [
        { reasoningEffort: "none" },
        { reasoningEffort: "low" },
        { reasoningEffort: "high" },
        { reasoningEffort: "max" },
      ],
      defaultEffortLevel: "high",
      defaultReasoningEffort: "high",
      supportsAdaptiveThinking: true,
    };
    await expect(provider.getAvailableModels()).resolves.toEqual([
      {
        id: "deepseek-v4-flash",
        name: "deepseek-v4-flash",
        contextWindow: 252_000,
        ...deepseekEffort,
      },
      {
        id: "deepseek-v4-flash-0731",
        name: "deepseek-v4-flash-0731",
        contextWindow: 252_000,
        ...deepseekEffort,
      },
    ]);
    expect(fetchMock).toHaveBeenCalledWith(
      "http://127.0.0.1:8001/v1/models",
      expect.anything(),
    );
  });

  it("reports itself usable with a configured endpoint and no ollama", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => vllmCatalog(["deepseek-v4-flash"])),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service()]);

    await expect(provider.isAuthenticated()).resolves.toBe(true);
  });

  it("launches through a model provider override, not --oss", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => vllmCatalog(["deepseek-v4-flash"])),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([
      service({ codexWireApi: "responses", contextWindowTokens: 252_000 }),
    ]);
    await provider.getAvailableModels();

    const args = provider.firstTurnArgs("deepseek-v4-flash");
    expect(args).toEqual([
      "exec",
      "-c",
      'model_providers.ya_vllm.name="DeepSeek V4 Flash"',
      "-c",
      'model_providers.ya_vllm.base_url="http://127.0.0.1:8001/v1"',
      "-c",
      'model_providers.ya_vllm.wire_api="responses"',
      "-c",
      'model_provider="ya_vllm"',
      "--json",
      "--skip-git-repo-check",
      "--model",
      "deepseek-v4-flash",
      "-c",
      "model_context_window=252000",
      "-s",
      "workspace-write",
      "-c",
      'approval_policy="never"',
    ]);
    expect(args).not.toContain("--oss");

    expect(provider.resumeTurnArgs("deepseek-v4-flash", "thread-1")).toEqual([
      "exec",
      "-s",
      "workspace-write",
      "-c",
      'approval_policy="never"',
      "resume",
      "thread-1",
      "-",
      "--json",
      "--skip-git-repo-check",
      "-c",
      'model_providers.ya_vllm.name="DeepSeek V4 Flash"',
      "-c",
      'model_providers.ya_vllm.base_url="http://127.0.0.1:8001/v1"',
      "-c",
      'model_providers.ya_vllm.wire_api="responses"',
      "-c",
      'model_provider="ya_vllm"',
      "-c",
      'model="deepseek-v4-flash"',
      "-c",
      "model_context_window=252000",
    ]);
    const fullAccess = { permissionMode: "bypassPermissions" } as const;
    expect(
      provider.firstTurnArgs("deepseek-v4-flash", fullAccess).slice(-4),
    ).toEqual(["-s", "danger-full-access", "-c", 'approval_policy="never"']);
    expect(
      provider
        .resumeTurnArgs("deepseek-v4-flash", "thread-1", fullAccess)
        .slice(0, 6),
    ).toEqual([
      "exec",
      "-s",
      "danger-full-access",
      "-c",
      'approval_policy="never"',
      "resume",
    ]);
  });

  it("keeps an endpoint's routes when a later catalog read fails", async () => {
    const fetchMock = vi.fn(async () => vllmCatalog(["deepseek-v4-flash"]));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service()]);
    await provider.getAvailableModels();

    // Unreadable answers teach nothing; the session's next turn still goes to
    // the endpoint it was using rather than to the local provider.
    for (const unreadable of [
      async () => new Response("overloaded", { status: 503 }),
      async () => new Response(JSON.stringify({ object: "list" })),
      async () => {
        throw new DOMException("The operation timed out.", "TimeoutError");
      },
    ]) {
      fetchMock.mockImplementationOnce(unreadable);
      await expect(provider.getAvailableModels()).resolves.toEqual([]);
      expect(
        provider.resumeTurnArgs("deepseek-v4-flash", "thread-1"),
      ).toContain('model_provider="ya_vllm"');
    }

    // A successful read is authoritative, including one that no longer lists
    // the model.
    fetchMock.mockImplementationOnce(async () => vllmCatalog(["other-model"]));
    await provider.getAvailableModels();
    expect(provider.resumeTurnArgs("deepseek-v4-flash", "thread-1")).toContain(
      'model_provider="ollama"',
    );
  });

  it("underscores a hyphenated service id into the provider key", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => vllmCatalog(["deepseek-v4-flash"])),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service({ id: "local-vllm" })]);
    await provider.getAvailableModels();

    // The same key the export writes into ya-local-vllm.config.toml, which is
    // why both spell it through the shared `codexProviderKey`.
    expect(provider.firstTurnArgs("deepseek-v4-flash")).toContain(
      'model_provider="ya_local_vllm"',
    );
  });

  it("quotes a label and a model id that carry TOML metacharacters", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => vllmCatalog(['deepseek\\v4 "flash"'])),
    );
    const provider = new ExposedCodexOSSProvider();
    // Both are values the user or the endpoint can supply: a label only has to
    // be trimmed and free of control characters, and a model id is whatever
    // the catalog row says.
    provider.setGatewayServices([service({ label: 'My "vLLM" \\ box' })]);
    await provider.getAvailableModels();

    expect(provider.firstTurnArgs('deepseek\\v4 "flash"')).toContain(
      'model_providers.ya_vllm.name="My \\"vLLM\\" \\\\ box"',
    );
    expect(
      provider.resumeTurnArgs('deepseek\\v4 "flash"', "thread-1"),
    ).toContain('model="deepseek\\\\v4 \\"flash\\""');
  });

  it("carries the selected effort to the endpoint, and nothing when unset", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => vllmCatalog(["deepseek-v4-flash"])),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service()]);
    await provider.getAvailableModels();

    expect(
      provider.firstTurnArgs("deepseek-v4-flash", { effort: "max" }),
    ).toContain('model_reasoning_effort="max"');
    expect(
      provider.resumeTurnArgs("deepseek-v4-flash", "thread-1", {
        effort: "low",
      }),
    ).toContain('model_reasoning_effort="low"');

    // A vanilla turn states no effort, so the endpoint keeps its own default.
    expect(provider.firstTurnArgs("deepseek-v4-flash").join(" ")).not.toContain(
      "model_reasoning_effort",
    );
  });

  it("snaps an unlisted effort down rather than asking for it", async () => {
    // DeepSeek V4 treats medium exactly as low, so it lists only the levels
    // that reach a distinct behavior; a session carrying medium from another
    // model must not end up buying more thinking than was asked for.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => vllmCatalog(["deepseek-v4-flash"])),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service()]);
    await provider.getAvailableModels();

    expect(
      provider.firstTurnArgs("deepseek-v4-flash", { effort: "medium" }),
    ).toContain('model_reasoning_effort="low"');
    expect(
      provider.firstTurnArgs("deepseek-v4-flash", { effort: "xhigh" }),
    ).toContain('model_reasoning_effort="high"');
  });

  it("turns thinking off through the effort the wire does carry", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => vllmCatalog(["deepseek-v4-flash"])),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service()]);
    await provider.getAvailableModels();

    expect(
      provider.firstTurnArgs("deepseek-v4-flash", {
        thinking: { type: "disabled" },
      }),
    ).toContain('model_reasoning_effort="none"');
  });

  it("takes configured levels over the model family YA knows", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => vllmCatalog(["deepseek-v4-flash"])),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([
      service({ effortLevels: ["low", "medium"], defaultEffortLevel: "low" }),
    ]);
    const [model] = await provider.getAvailableModels();

    expect(model?.supportedEffortLevels).toEqual(["low", "medium"]);
    expect(model?.defaultEffortLevel).toBe("low");
    expect(
      provider.firstTurnArgs("deepseek-v4-flash", { effort: "medium" }),
    ).toContain('model_reasoning_effort="medium"');
  });

  it("states no effort for a model nothing describes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => vllmCatalog(["qwen3-coder-30b"])),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service()]);
    const [model] = await provider.getAvailableModels();

    // Said explicitly rather than left unstated: the client offers a thinking
    // control for a model that says nothing, so silence would show one here.
    expect(model?.supportsEffort).toBe(false);
    expect(model?.supportsAdaptiveThinking).toBe(false);
    expect(model?.supportedEffortLevels).toBeUndefined();
    expect(
      provider.firstTurnArgs("qwen3-coder-30b", { effort: "high" }).join(" "),
    ).not.toContain("model_reasoning_effort");
  });

  it("offers the effort a copilot-style row advertises, as Claude Gateway does", async () => {
    // The asymmetry this covers: CodexOSS used to ignore a row's own claim, so
    // the same endpoint offered effort through one provider and not the other.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          data: [
            {
              id: "gpt-5-codex",
              capabilities: { supports: { reasoning_effort: ["low", "high"] } },
            },
          ],
        }),
      ),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service()]);
    const [model] = await provider.getAvailableModels();

    expect(model).toMatchObject({
      supportsEffort: true,
      supportedEffortLevels: ["low", "high"],
      supportsAdaptiveThinking: true,
    });
    expect(provider.firstTurnArgs("gpt-5-codex", { effort: "high" })).toContain(
      'model_reasoning_effort="high"',
    );
  });

  it("offers what the endpoint answered when nothing else describes the model", async () => {
    // A vLLM row for an unknown family states nothing, so without the probe
    // this model would carry no effort control at all.
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) =>
        String(input).endsWith("/v1/models")
          ? vllmCatalog(["qwen3-coder-30b"])
          : new Response(
              JSON.stringify({
                error: {
                  message:
                    "{'loc': 'body.reasoning_effort', 'msg': \"Input should " +
                    "be 'none', 'low', 'high'\"}",
                },
              }),
              { status: 400 },
            ),
      ),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service()]);
    const [model] = await provider.getAvailableModels();

    expect(model).toMatchObject({
      supportsEffort: true,
      supportedEffortLevels: ["low", "high"],
      supportsAdaptiveThinking: true,
      // The Responses API carries "none", so thinking-off is expressible.
      supportedReasoningEfforts: [
        { reasoningEffort: "none" },
        { reasoningEffort: "low" },
        { reasoningEffort: "high" },
      ],
    });
    // A launch must reach the same answer the catalog read published, which it
    // cannot re-derive from configuration alone.
    expect(
      provider.firstTurnArgs("qwen3-coder-30b", { effort: "high" }),
    ).toContain('model_reasoning_effort="high"');
  });

  it("does not ask an endpoint whose levels are already configured", async () => {
    const fetchMock = vi.fn(async () => vllmCatalog(["qwen3-coder-30b"]));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service({ effortLevels: ["low", "high"] })]);
    await provider.getAvailableModels();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining("/v1/chat/completions"),
      expect.anything(),
    );
  });

  it("still emits the legacy chat wire API when one is configured", async () => {
    // Current Codex refuses `chat`, but an older CLI needs it, so an explicit
    // choice is passed through rather than silently upgraded.
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => vllmCatalog(["deepseek-v4-flash"])),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service({ codexWireApi: "chat" })]);
    await provider.getAvailableModels();

    expect(provider.firstTurnArgs("deepseek-v4-flash")).toContain(
      'model_providers.ya_vllm.wire_api="chat"',
    );
  });

  it("keeps the ollama path when no endpoint is configured", () => {
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([]);

    expect(provider.firstTurnArgs("qwen2.5-coder:32b-32k")).toEqual([
      "exec",
      "--oss",
      "--local-provider",
      "ollama",
      "--json",
      "--skip-git-repo-check",
      "--model",
      "qwen2.5-coder:32b-32k",
      "-s",
      "workspace-write",
      "-c",
      'approval_policy="never"',
    ]);
  });

  it("ignores an endpoint that did not opt into CodexOSS", async () => {
    const fetchMock = vi.fn(async () => vllmCatalog(["deepseek-v4-flash"]));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service({ codexEnabled: false })]);

    // No endpoint is available to it, so it falls back to asking Ollama.
    await provider.getAvailableModels();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("launches a collision-qualified model under its plain name", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) =>
        url.startsWith("http://127.0.0.1:8001")
          ? vllmCatalog(["shared-model"])
          : vllmCatalog(["shared-model"], 32_768),
      ),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([
      service(),
      service({ id: "second", label: "", url: "http://127.0.0.1:8002" }),
    ]);

    const models = await provider.getAvailableModels();
    expect(models.map((model) => model.id)).toEqual([
      "vllm::shared-model",
      "second::shared-model",
    ]);

    const args = provider.firstTurnArgs("second::shared-model");
    expect(args).toContain(
      'model_providers.ya_second.base_url="http://127.0.0.1:8002/v1"',
    );
    expect(args[args.indexOf("--model") + 1]).toBe("shared-model");
  });

  it("launches the literal and qualified models when their ids collide", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      vllmCatalog(url.includes(":8001/") ? ["b::model"] : ["model"]),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([
      service({ id: "a" }),
      service({ id: "b", url: "http://127.0.0.1:8002" }),
      service({ id: "c", url: "http://127.0.0.1:8003" }),
    ]);

    const models = await provider.getAvailableModels();
    expect(models.map(({ id }) => id)).toEqual([
      "a::b::model",
      "b::model",
      "c::model",
    ]);
    for (const [model, serviceId, modelId] of [
      ["a::b::model", "a", "b::model"],
      ["b::model", "b", "model"],
    ] as const) {
      const route = await provider.launchRoute({ model });
      expect(route).toMatchObject({ serviceId, modelId });
      const args = provider.firstTurnArgs(model, {}, route);
      expect(args).toContain(`model_provider="ya_${serviceId}"`);
      expect(args[args.indexOf("--model") + 1]).toBe(modelId);
    }
    await expect(
      provider.launchRoute({ model: "b::model", gatewayServiceId: "a" }),
    ).resolves.toMatchObject({ serviceId: "a", modelId: "b::model" });
  });

  it.each([
    { model: "b::model", modelId: "model", native: false },
    { model: "b::b::model", modelId: "b::model", native: false },
    { model: "b::model", modelId: "b::model", native: true },
  ])(
    "cold-resumes $model (native: $native) as $modelId",
    async ({ model, modelId, native }) => {
      vi.stubGlobal("fetch", async (url: string) =>
        vllmCatalog(url.includes(":8001/") ? ["model"] : ["model", "b::model"]),
      );
      const services = [
        service({ id: "a" }),
        service({ id: "b", url: "http://127.0.0.1:8002" }),
      ];
      if (!native) {
        const provider = new ExposedCodexOSSProvider();
        provider.setGatewayServices(services);
        const launch = await provider.launchRoute({ model });
        const args = provider.firstTurnArgs(model, {}, launch);
        expect(args).toContain('model_provider="ya_b"');
        expect(args[args.indexOf("--model") + 1]).toBe(modelId);
      }

      const restartedProvider = new ExposedCodexOSSProvider();
      restartedProvider.setGatewayServices(services);
      const resume = await restartedProvider.launchRoute({
        model,
        resumeSessionId: "thread-1",
        gatewayProviderKey: "ya_b",
        gatewayModelIsNative: native,
      });
      expect(
        restartedProvider.resumeTurnArgs(model, "thread-1", {}, resume),
      ).toEqual(
        expect.arrayContaining(['model_provider="ya_b"', `model="${modelId}"`]),
      );
    },
  );

  it.skipIf(process.platform === "win32")(
    "keeps the native model on the next turn after a gateway label change",
    async () => {
      const fixture = await gatewayResumeFixture();
      const { provider, supervisor } = await fixture.newOwner(false);
      const session = await supervisor.startSession(
        fixture.cwd,
        { text: "first turn" },
        undefined,
        { model: "b::b::model" },
      );
      if (!("sessionId" in session)) throw new Error("start was queued");
      await vi.waitFor(() => expect(session.state.type).toBe("idle"));
      const [firstTurn] = await fixture.turnArgs();
      expect(firstTurn?.[firstTurn.indexOf("--model") + 1]).toBe("b::model");

      provider.setGatewayServices(
        fixture.services.map((entry) =>
          entry.id === "b" ? { ...entry, label: "Renamed B" } : entry,
        ),
      );
      expect(session.queueMessage({ text: "second turn" }).success).toBe(true);
      await vi.waitFor(() => expect(session.state.type).toBe("idle"));
      const [, secondTurn] = await fixture.turnArgs();
      expect(secondTurn).toEqual(
        expect.arrayContaining([
          'model_providers.ya_b.name="Renamed B"',
          "-c",
          'model="b::model"',
        ]),
      );
    },
  );

  it.skipIf(process.platform === "win32")(
    "uses the literal rollout model on two cold resumes across a metadata write",
    async () => {
      const fixture = await gatewayResumeFixture();
      await fixture.writeRollout("b::model");

      for (const resumeNumber of [1, 2]) {
        const { metadata, startSession, supervisor } = await fixture.newOwner();
        const session = await supervisor.resumeSession(
          fixture.sessionId,
          fixture.cwd,
          { text: `resume ${resumeNumber}` },
          undefined,
          { providerName: "codex-oss" },
        );
        if (!("sessionId" in session)) throw new Error("resume was queued");
        await vi.waitFor(() => expect(session.state.type).toBe("idle"));
        const turns = await fixture.turnArgs();
        expect(turns).toHaveLength(resumeNumber);
        expect(turns.at(-1)).toContain('model="b::model"');
        expect(startSession).toHaveBeenCalledWith(
          expect.objectContaining({
            gatewayProviderKey: "ya_b",
            gatewayModelIsNative: true,
          }),
        );
        expect(
          metadata.getEffectiveLaunchSettings(session.sessionId),
        ).toMatchObject({
          requestedModel: "b::model",
        });
        await expect(supervisor.abortProcess(session.id)).resolves.toBe(true);
      }
    },
  );

  it.skipIf(process.platform === "win32").each([true, false])(
    "keeps the native name behind a saved picker id during a catalog 503 (rollout: %s)",
    async (hasRollout) => {
      const fixture = await gatewayResumeFixture();
      const first = await fixture.newOwner(!hasRollout);
      const message = { text: "use the qualified picker entry" };
      const selection = { model: "b::model" };
      const session = hasRollout
        ? await first.supervisor.startSession(
            fixture.cwd,
            message,
            undefined,
            selection,
          )
        : await first.supervisor.resumeSession(
            fixture.sessionId,
            fixture.cwd,
            message,
            undefined,
            selection,
          );
      if (!("sessionId" in session)) throw new Error("start was queued");
      await vi.waitFor(() => expect(session.state.type).toBe("idle"));
      const [firstTurn] = await fixture.turnArgs();
      expect(firstTurn).toContain('model_provider="ya_b"');
      await expect(first.supervisor.abortProcess(session.id)).resolves.toBe(
        true,
      );
      if (hasRollout) {
        expect(firstTurn?.[firstTurn.indexOf("--model") + 1]).toBe("model");
        await fixture.writeRollout("model");
        await first.metadata.recordEffectiveLaunchSettings(fixture.sessionId, {
          permissionMode: session.permissionMode,
          requestedModel: session.requestedModel ?? null,
          serviceTier: null,
          effort: null,
          thinking: null,
        });
      } else {
        expect(firstTurn).toContain('model="model"');
        expect(
          first.metadata.getEffectiveLaunchSettings(session.sessionId),
        ).toMatchObject({
          requestedModel: "b::model",
          gatewayServiceId: "b",
          gatewayModelId: "model",
        });
      }

      fixture.failCatalogA();
      const { startSession, supervisor } = await fixture.newOwner();
      const resumed = await supervisor.resumeSession(
        fixture.sessionId,
        fixture.cwd,
        { text: "continue with service a offline" },
        undefined,
        { providerName: "codex-oss" },
      );
      if (!("sessionId" in resumed)) throw new Error("resume was queued");
      await vi.waitFor(() => expect(resumed.state.type).toBe("idle"));
      const [, resumeTurn] = await fixture.turnArgs();
      expect(fixture.fetchCatalog).toHaveBeenCalledWith(
        "http://127.0.0.1:8001/v1/models",
        expect.anything(),
      );
      expect(resumeTurn).toEqual(
        expect.arrayContaining(['model_provider="ya_b"', 'model="model"']),
      );
      expect(startSession).toHaveBeenCalledWith(
        expect.objectContaining({ model: "model", gatewayModelIsNative: true }),
      );
    },
  );

  describe.each(["resume", "reactivate"])("cold HTTP /%s", (route) => {
    it.skipIf(process.platform === "win32").each([
      {
        name: "keeps a literal rollout model",
        rolloutModel: "b::model",
        actualModel: "b::model",
      },
      {
        name: "prefers the rollout model during a catalog 503",
        rolloutModel: "model",
        catalogUnavailable: true,
        actualModel: "model",
      },
      {
        name: "keeps the saved native name without a rollout during a catalog 503",
        savedNativeModel: "model",
        catalogUnavailable: true,
        actualModel: "model",
      },
      {
        name: "honors an explicit picker selection over the rollout model",
        rolloutModel: "b::model",
        modelOverride: "b::model",
        actualModel: "model",
      },
      {
        name: "honors an explicit picker selection over the saved native name",
        savedNativeModel: "model",
        modelOverride: "b::b::model",
        actualModel: "b::model",
      },
    ])(
      "$name",
      async ({
        rolloutModel,
        savedNativeModel,
        catalogUnavailable,
        modelOverride,
        actualModel,
      }) => {
        const fixture = await gatewayResumeFixture();
        const { cwd, reader, sessionId } = fixture;
        if (rolloutModel) await fixture.writeRollout(rolloutModel);
        if (catalogUnavailable) fixture.failCatalogA();

        const { metadata, startSession, supervisor } = await fixture.newOwner();
        await metadata.setProvider(sessionId, "codex-oss");
        await metadata.recordEffectiveLaunchSettings(sessionId, {
          permissionMode: "default",
          requestedModel: "b::model",
          serviceTier: null,
          thinking: null,
          effort: null,
          ...(savedNativeModel
            ? { gatewayServiceId: "b", gatewayModelId: savedNativeModel }
            : {}),
        });

        const scanner = new ProjectScanner({
          projectsDir: join(cwd, "empty"),
          enableCodex: false,
          enableGemini: false,
        });
        onTestFinished(() => scanner.dispose());
        const emptyReader = new ClaudeSessionReader({
          sessionDir: join(cwd, "empty"),
        });
        const routes = createSessionsRoutes({
          supervisor,
          scanner,
          readerFactory: (project) =>
            project.provider === "codex" || project.provider === "codex-oss"
              ? reader
              : emptyReader,
          codexReaderFactory: () => reader,
          grokSessionsDir: join(cwd, "empty"),
          piSessionsDir: join(cwd, "empty"),
          sessionMetadataService: metadata,
        });
        const text = "continue over HTTP";
        const response = await routes.request(
          `/projects/${encodeProjectId(cwd)}/sessions/${sessionId}/${route}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              ...(route === "resume" ? { message: text } : {}),
              ...(modelOverride ? { model: modelOverride } : {}),
            }),
          },
        );
        const body = await response.json();
        expect(response.status, JSON.stringify(body)).toBe(200);
        const process = supervisor.getProcess(body.processId);
        expect(process?.gatewayModelId).toBe(actualModel);
        expect(startSession).toHaveBeenCalledWith(
          expect.objectContaining({ gatewayModelIsNative: !modelOverride }),
        );
        if (catalogUnavailable) {
          expect(fixture.fetchCatalog).toHaveBeenCalledWith(
            "http://127.0.0.1:8001/v1/models",
            expect.anything(),
          );
        }

        if (route === "reactivate") {
          expect(process?.queueMessage({ text }).success).toBe(true);
        }
        await vi.waitFor(() => expect(process?.state.type).toBe("idle"));
        const [turn] = await fixture.turnArgs();
        expect(turn).toEqual(
          expect.arrayContaining([
            'model_provider="ya_b"',
            `model="${actualModel}"`,
          ]),
        );
      },
    );
  });

  it.skipIf(process.platform === "win32")(
    "keeps the launch builder's inherited picker id when the supervisor has no saved model or rollout",
    async () => {
      const { cwd, sessionId, newOwner } = await gatewayResumeFixture();
      const { metadata, supervisor } = await newOwner(false);
      await metadata.setRequestedModel(sessionId, "b::model");
      const launch = createSessionLaunchSettings({
        sessionMetadataService: metadata,
      }).buildResumeLaunch({
        sessionId,
        providerName: "codex-oss",
        workingProjectPath: cwd,
        request: { resumeMode: "full" },
      });
      if ("error" in launch) throw new Error(launch.error);

      const process = await supervisor.reactivateSession(
        launch.projectPath,
        sessionId,
        undefined,
        launch.settings,
      );
      expect(process.requestedModel).toBe("b::model");
      expect(process.gatewayModelId).toBe("model");
    },
  );

  it("keeps a literal model name containing another service's prefix on launch and resume", async () => {
    vi.stubGlobal("fetch", async (url: string) =>
      vllmCatalog(url.includes(":8001/") ? ["b::model"] : ["model"]),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([
      service({ id: "a" }),
      service({ id: "b", url: "http://127.0.0.1:8002" }),
    ]);

    const model = "b::model";
    const launch = await provider.launchRoute({ model });
    expect(launch).toMatchObject({ serviceId: "a", modelId: model });
    const resume = await provider.launchRoute({
      model,
      resumeSessionId: "thread-1",
      gatewayProviderKey: "ya_a",
    });
    expect(resume).toEqual(launch);
    await expect(
      provider.launchRoute({ model: `a::${model}`, gatewayServiceId: "a" }),
    ).resolves.toEqual(launch);
    await expect(
      provider.launchRoute({ model: "b::foreign", gatewayServiceId: "a" }),
    ).rejects.toThrow("does not belong to the session's bound service a");
    expect(provider.firstTurnArgs(model, {}, launch)).toContain(
      'model_provider="ya_a"',
    );
    expect(provider.resumeTurnArgs(model, "thread-1", {}, resume)).toEqual(
      expect.arrayContaining(['model_provider="ya_a"', 'model="b::model"']),
    );
  });

  it("launches a worker that never read its catalog against the endpoint the server chose", async () => {
    // A provider-host worker: the same configuration, and no catalog read.
    const fetchMock = vi.fn(async () => {
      throw new Error("a worker must not read the catalog");
    });
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ExposedCodexOSSProvider({
      installationCoordinator: noInstallation,
    });
    provider.setGatewayServices([service()]);
    const chosen = { serviceId: "vllm", modelId: "deepseek-v4-flash" };

    // Resolved from its own empty catalog, the model looks local.
    expect(provider.firstTurnArgs("deepseek-v4-flash")).toContain("--oss");

    const route = await provider.launchRoute({
      model: "deepseek-v4-flash",
      gatewayRoute: chosen,
    });
    expect(route).toEqual(chosen);
    expect(provider.firstTurnArgs("deepseek-v4-flash", {}, route)).toContain(
      'model_provider="ya_vllm"',
    );
    await expect(
      provider.launchRoute({ model: "llama3.2", gatewayRoute: null }),
    ).resolves.toBeNull();

    const session = await provider.startSession({
      cwd: "/tmp",
      model: "deepseek-v4-flash",
      gatewayRoute: chosen,
    });
    expect(session.gatewayServiceId).toBe("vllm");
    await session.abort();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("reads its catalog once to place a model it has not seen", async () => {
    const fetchMock = vi.fn(async () => vllmCatalog(["deepseek-v4-flash"]));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ExposedCodexOSSProvider({
      installationCoordinator: noInstallation,
    });
    // Stated levels keep the read from also probing the endpoint's efforts,
    // so every request counted here is a catalog read.
    provider.setGatewayServices([service({ effortLevels: ["low", "high"] })]);

    // After a server restart nothing has read the catalog yet.
    const session = await provider.startSession({
      cwd: "/tmp",
      model: "deepseek-v4-flash",
    });
    expect(session.gatewayServiceId).toBe("vllm");
    await session.abort();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await expect(
      provider.launchRoute({ model: "deepseek-v4-flash" }),
    ).resolves.toMatchObject({
      serviceId: "vllm",
      modelId: "deepseek-v4-flash",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("keeps a session on its launch endpoint after a second one starts serving its model", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => vllmCatalog(["deepseek-v4-flash"])),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service()]);
    await provider.getAvailableModels();
    const launched = await provider.launchRoute({ model: "deepseek-v4-flash" });

    provider.setGatewayServices([
      service(),
      service({ id: "second", label: "", url: "http://127.0.0.1:8002" }),
    ]);
    const models = await provider.getAvailableModels();
    // The catalog now names the model only with a service prefix, so the bare
    // id the session launched with places nowhere.
    expect(models.map((model) => model.id)).toEqual([
      "vllm::deepseek-v4-flash",
      "second::deepseek-v4-flash",
    ]);
    expect(provider.resumeTurnArgs("deepseek-v4-flash", "thread-1")).toContain(
      'model_provider="ollama"',
    );

    expect(
      provider.resumeTurnArgs("deepseek-v4-flash", "thread-1", {}, launched),
    ).toContain('model_provider="ya_vllm"');

    const coldResume = {
      model: "deepseek-v4-flash",
      resumeSessionId: "thread-1",
      gatewayProviderKey: "ya_vllm",
    };
    await expect(provider.launchRoute(coldResume)).resolves.toMatchObject({
      serviceId: "vllm",
      modelId: "deepseek-v4-flash",
    });
    provider.setGatewayServices([
      service({ id: "second", url: "http://127.0.0.1:8002" }),
    ]);
    await expect(provider.launchRoute(coldResume)).rejects.toThrow(
      "bound to gateway service ya_vllm",
    );
  });

  it("waits for a running refresh before resolving a model absent from the previous catalog", async () => {
    const fetchMock = vi.fn(async () => vllmCatalog(["old-model"]));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service({ effortLevels: ["low"] })]);
    await provider.getAvailableModels();

    const pending = Promise.withResolvers<Response>();
    fetchMock.mockReturnValueOnce(pending.promise);
    const refresh = provider.getAvailableModels({ forceRefresh: true });
    const launch = provider.launchRoute({ model: "new-model" });
    pending.resolve(vllmCatalog(["new-model"]));

    await expect(refresh).resolves.toMatchObject([{ id: "new-model" }]);
    await expect(launch).resolves.toMatchObject({
      serviceId: "vllm",
      modelId: "new-model",
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("routes a start to a gateway that recovered since the previous catalog read", async () => {
    const fetchMock = vi
      .fn(async () => vllmCatalog(["recovered-model"]))
      .mockResolvedValueOnce(new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ExposedCodexOSSProvider({
      installationCoordinator: noInstallation,
    });
    provider.setGatewayServices([service({ effortLevels: ["low"] })]);
    await expect(provider.getAvailableModels()).resolves.toEqual([]);

    const session = await provider.startSession({
      cwd: "/tmp",
      model: "recovered-model",
    });
    try {
      expect(session.gatewayServiceId).toBe("vllm");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      await session.abort();
    }
  });

  it("resumes a qualified model on its bound gateway during a cold catalog outage", async () => {
    const fetchMock = vi.fn(async () => new Response(null, { status: 503 }));
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service({ id: "b" })]);

    const options = {
      model: "b::model",
      resumeSessionId: "thread-1",
      gatewayServiceId: "b",
    };
    const route = await provider.launchRoute(options);
    expect(route).toMatchObject({ serviceId: "b", modelId: "model" });
    expect(
      provider.resumeTurnArgs(options.model, "thread-1", {}, route),
    ).toEqual(
      expect.arrayContaining(['model_provider="ya_b"', 'model="model"']),
    );
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retains the last launch facts for a failed service when another service is relabeled", async () => {
    const readA = vi.fn(async () =>
      Response.json({
        data: [
          { id: "a-model", context_window: 64_000, thinking_levels: ["high"] },
        ],
      }),
    );
    vi.stubGlobal("fetch", async (url: string) => {
      if (url.includes(":8001/")) return readA();
      if (url.includes(":8002/")) return vllmCatalog(["b-model"]);
      return new Response(null, { status: 503 });
    });
    const provider = new ExposedCodexOSSProvider();
    const a = service({ id: "a" });
    const b = service({ id: "b", url: "http://127.0.0.1:8002" });
    provider.setGatewayServices([a, b]);
    await provider.getAvailableModels();

    readA.mockImplementation(async () => new Response(null, { status: 503 }));
    provider.setGatewayServices([a, { ...b, label: "Renamed B" }]);
    await expect(provider.getAvailableModels()).resolves.toMatchObject([
      { id: "b-model" },
    ]);
    const retained = {
      serviceId: "a",
      modelId: "a-model",
      contextWindow: 64_000,
      effort: { levels: ["high"] },
    };
    await expect(
      provider.launchRoute({ model: "a-model" }),
    ).resolves.toMatchObject(retained);
    await expect(
      provider.launchRoute({ model: "a-model", gatewayServiceId: "a" }),
    ).resolves.toMatchObject(retained);

    provider.setGatewayServices([{ ...a, url: "http://127.0.0.1:8003" }, b]);
    await expect(
      provider.launchRoute({ model: "a-model" }),
    ).resolves.toBeNull();
  });

  it("publishes the newer catalog when an old fetch finishes last", async () => {
    let finishOld!: (response: Response) => void;
    const old = new Promise<Response>((resolve) => {
      finishOld = resolve;
    });
    const fetchMock = vi.fn(async (url: string) =>
      url.includes(":8001/")
        ? old
        : Response.json({
            data: [
              {
                id: "new-model",
                context_window: 128_000,
                thinking_levels: ["high"],
              },
            ],
          }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const provider = new ExposedCodexOSSProvider({
      installationCoordinator: noInstallation,
    });
    provider.setGatewayServices([service()]);
    const stale = provider.getAvailableModels();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    provider.setGatewayServices([
      service({ url: "http://127.0.0.1:8002", effortLevels: ["low"] }),
    ]);
    const fresh = await provider.getAvailableModels();
    expect(fresh).toMatchObject([
      {
        id: "new-model",
        contextWindow: 128_000,
        supportedEffortLevels: ["low"],
      },
    ]);
    finishOld(
      Response.json({
        data: [
          {
            id: "old-model",
            context_window: 500_000,
            thinking_levels: ["high"],
          },
        ],
      }),
    );
    expect(await stale).toEqual(fresh);
    expect(provider.resolveServiceForModel("old-model")).toBeUndefined();
    expect(provider.firstTurnArgs("new-model", { effort: "high" })).toContain(
      'model_reasoning_effort="low"',
    );
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("resolves launch settings from the new generation before another picker read", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          data: [
            { id: "model", context_window: 64_000, thinking_levels: ["high"] },
          ],
        }),
      ),
    );
    const provider = new ExposedCodexOSSProvider({
      installationCoordinator: noInstallation,
    });
    provider.setGatewayServices([service()]);
    await provider.getAvailableModels();

    provider.setGatewayServices([
      service({ effortLevels: ["low"], contextWindowTokens: 32_000.75 }),
    ]);
    const route = await provider.launchRoute({ model: "model" });
    for (const args of [
      provider.firstTurnArgs("model", { effort: "high" }, route),
      provider.resumeTurnArgs("model", "thread-1", { effort: "high" }, route),
    ]) {
      expect(args).toContain('model_reasoning_effort="low"');
      expect(args[args.indexOf("model_context_window=32000") - 1]).toBe("-c");
    }
  });

  it.each([
    { capability: {}, supportsOff: false },
    { capability: { thinking_levels: [] }, supportsOff: false },
    { capability: { supported_reasoning_levels: ["none"] }, supportsOff: true },
  ])(
    "preserves explicit off and leaves absent or empty effort unspecified ($capability)",
    async ({ capability, supportsOff }) => {
      vi.stubGlobal(
        "fetch",
        vi.fn(async (url: string) =>
          url.endsWith("/v1/models")
            ? Response.json({ data: [{ id: "unknown-model", ...capability }] })
            : new Response("schema unavailable", { status: 400 }),
        ),
      );
      const provider = new ExposedCodexOSSProvider();
      provider.setGatewayServices([service()]);
      const [model] = await provider.getAvailableModels();
      expect(model?.supportsEffort).toBe(false);
      expect(model?.supportsAdaptiveThinking).toBe(supportsOff);
      expect(model?.supportedReasoningEfforts).toEqual(
        supportsOff ? [{ reasoningEffort: "none" }] : undefined,
      );
      const args = provider.firstTurnArgs("unknown-model", {
        thinking: { type: "disabled" },
      });
      expect(args.includes('model_reasoning_effort="none"')).toBe(supportsOff);
    },
  );

  it("invalidates getModelCatalogCacheKey when active codexServices change", () => {
    const provider = new ExposedCodexOSSProvider({
      installationCoordinator: noInstallation,
    });
    const withoutServices = provider.getModelCatalogCacheKey();

    provider.setGatewayServices([service({ codexEnabled: false })]);
    expect(provider.getModelCatalogCacheKey()).toBe(withoutServices);

    const base = service({
      id: "neon",
      label: "Neon",
      shortName: "neon",
      url: "http://127.0.0.1:8787",
      contextWindowTokens: 1_000_000,
      effortLevels: ["low", "medium", "high", "xhigh"],
      defaultEffortLevel: "high",
      codexWireApi: "responses",
    });
    provider.setGatewayServices([base]);
    const keyBase = provider.getModelCatalogCacheKey();
    expect(keyBase).not.toBe(withoutServices);

    const variants: GatewayService[] = [
      { ...base, url: "http://127.0.0.1:8788" },
      { ...base, label: "Neon Proxy" },
      { ...base, shortName: "neo" },
      { ...base, contextWindowTokens: 1_048_576 },
      { ...base, effortLevels: ["low", "high"] },
      { ...base, codexWireApi: "chat" },
    ];
    for (const variant of variants) {
      provider.setGatewayServices([variant]);
      expect(provider.getModelCatalogCacheKey()).not.toBe(keyBase);
    }

    provider.setGatewayServices([]);
    expect(provider.getModelCatalogCacheKey()).toBe(withoutServices);
  });

  it("passes --skip-git-repo-check on first turn and resume for gateway and local runs", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => vllmCatalog(["gemini-4-neon"], 1_048_576)),
    );
    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service({ id: "neon", label: "Neon" })]);
    await provider.getAvailableModels();

    expect(provider.firstTurnArgs("gemini-4-neon")).toContain(
      "--skip-git-repo-check",
    );
    expect(provider.resumeTurnArgs("gemini-4-neon", "thread-1")).toContain(
      "--skip-git-repo-check",
    );

    provider.setGatewayServices([]);
    expect(provider.firstTurnArgs("qwen2.5-coder:32b")).toContain(
      "--skip-git-repo-check",
    );
    expect(provider.resumeTurnArgs("qwen2.5-coder:32b", "thread-1")).toContain(
      "--skip-git-repo-check",
    );
  });

  it("reads 1M+ context windows and advertised reasoning levels for gemini-4-neon with and without configured effortLevels", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: string | URL | Request) => {
        if (String(input).endsWith("/v1/models")) {
          return Response.json({
            data: [
              {
                id: "gemini-4-neon",
                context_window: 1_048_576,
                input_token_limit: 1_000_000,
                output_token_limit: 16_384,
                thinking_levels: ["none", "low", "medium", "high", "xhigh"],
              },
              {
                id: "gemini-4-neon-alt",
                input_token_limit: 983_616,
                output_token_limit: 16_384,
                supported_reasoning_levels: [
                  { effort: "low" },
                  { effort: "high" },
                ],
              },
            ],
          });
        }
        return new Response(JSON.stringify({ ok: true }), { status: 200 });
      }),
    );

    const provider = new ExposedCodexOSSProvider();
    provider.setGatewayServices([service({ id: "neon", label: "Neon" })]);
    const advertised = await provider.getAvailableModels();

    expect(advertised).toEqual([
      {
        id: "gemini-4-neon",
        name: "gemini-4-neon",
        contextWindow: 1_048_576,
        supportsEffort: true,
        supportedEffortLevels: ["low", "medium", "high", "xhigh"],
        supportedReasoningEfforts: [
          { reasoningEffort: "none" },
          { reasoningEffort: "low" },
          { reasoningEffort: "medium" },
          { reasoningEffort: "high" },
          { reasoningEffort: "xhigh" },
        ],
        supportsAdaptiveThinking: true,
      },
      {
        id: "gemini-4-neon-alt",
        name: "gemini-4-neon-alt",
        contextWindow: 1_000_000,
        supportsEffort: true,
        supportedEffortLevels: ["low", "high"],
        supportedReasoningEfforts: [
          { reasoningEffort: "low" },
          { reasoningEffort: "high" },
        ],
        supportsAdaptiveThinking: true,
      },
    ]);
    expect(
      provider.firstTurnArgs("gemini-4-neon", { effort: "xhigh" }),
    ).toContain('model_reasoning_effort="xhigh"');
    expect(
      provider.firstTurnArgs("gemini-4-neon", {
        thinking: { type: "disabled" },
      }),
    ).toContain('model_reasoning_effort="none"');

    provider.setGatewayServices([
      service({
        id: "neon",
        label: "Neon",
        contextWindowTokens: 1_000_000,
        effortLevels: ["low", "high"],
        defaultEffortLevel: "high",
      }),
    ]);
    const configured = await provider.getAvailableModels();
    expect(configured[0]).toMatchObject({
      id: "gemini-4-neon",
      contextWindow: 1_000_000,
      supportsEffort: true,
      supportedEffortLevels: ["low", "high"],
      defaultEffortLevel: "high",
      defaultReasoningEffort: "high",
    });
  });
});
