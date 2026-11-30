import { extractCodexOssUserText } from "./codex-oss-user-text.js";
import { nativeStorageScope } from "./native-storage-scope.js";
/**
 * CodexOSS Provider - Local models via Codex CLI with --oss flag.
 *
 * Spawns `codex exec --oss` for local model support (Ollama/LMStudio).
 * Uses the same session format as the SDK-based Codex provider.
 *
 * Multi-turn conversations use `codex exec resume <session_id>` to continue
 * sessions. This requires models with sufficient context window (32K+ recommended)
 * since Codex's system prompt is ~5-6K tokens.
 *
 * See docs/research/codex-local-models.md for background.
 */

import { type ChildProcess, exec, spawn } from "node:child_process";
import { realpath } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { join, resolve } from "node:path";
import type { Readable } from "node:stream";
import { promisify } from "node:util";
import { iterateJsonlRecords } from "@yep-anywhere/shared/jsonl";
import {
  codexProviderKey,
  tomlString,
  type GatewayService,
  type ModelInfo,
} from "@yep-anywhere/shared";
import {
  type CodexOssGatewayRoute,
  CodexOssGatewayCatalog,
  CodexOssGatewayBindingError,
  buildCodexOssModelArgs,
  buildCodexOssServiceLaunchArgs,
  codexOssModelCatalogCacheKey,
} from "./codex-oss-gateway-catalog.js";
import {
  type CodexToolCallContext,
  normalizeCodexCommandExecutionOutput,
  normalizeCodexToolInvocation,
} from "../../codex/normalization.js";
import { getLogger } from "../../logging/logger.js";
import {
  CODEX_INSTALLATION_FAMILY,
  type ProviderInstallationCoordinator,
  providerInstallationCoordinator,
} from "../../services/ProviderInstallationCoordinator.js";
import { codexOssResumeBinding } from "./codex-oss-resume.js";
import { codexCli } from "../cli-installation-runtime.js";
import { MessageQueue, type QueuedSDKUserMessage } from "../messageQueue.js";
import type { SDKMessage } from "../types.js";
import { stripYaControlPlaneCredentials } from "./env-filter.js";
import type {
  AgentProvider,
  AgentSession,
  AuthStatus,
  StartSessionOptions,
} from "./types.js";
import { inactiveProviderSessionOptionsResult } from "./types.js";
import {
  processTreeExists,
  processTreeSpawnOptions,
  signalProcessTree,
} from "../../utils/processTree.js";

const log = getLogger().child({ component: "codex-oss-provider" });

/** Where a chosen model lives: a configured endpoint, or Ollama when absent. */
type CodexModelRoute = Omit<CodexOssGatewayRoute, "serviceId"> & {
  serviceId?: string;
};
const execAsync = promisify(exec);
const TURN_SHUTDOWN_GRACE_MS = 2_000;

type CodexOssRuntime = {
  process?: ChildProcess;
  stop?: () => void;
  exit: Promise<number | null>;
};

function watchTurn(
  child: ChildProcess,
  timeoutMs: number,
  onTimeout: () => void,
) {
  let closed = false;
  let stopping = false;
  let escalation: ReturnType<typeof setTimeout> | undefined;
  let finishShutdown: () => void = () => {};
  const shutdown = new Promise<void>((resolveShutdown) => {
    finishShutdown = resolveShutdown;
  });
  const stop = () => {
    if (closed || stopping) return;
    stopping = true;
    clearTimeout(deadline);
    signalProcessTree(child, "SIGTERM");
    escalation = setTimeout(() => {
      signalProcessTree(child, "SIGKILL");
      // A descendant can start a new process group and retain the pipe.
      child.stdout?.destroy();
      child.stderr?.destroy();
      finishShutdown();
    }, TURN_SHUTDOWN_GRACE_MS);
  };
  const deadline = setTimeout(() => {
    if (closed || stopping) return;
    onTimeout();
    stop();
  }, timeoutMs);
  const exit = new Promise<number | null>((resolveExit) => {
    child.once("close", (code) => {
      closed = true;
      clearTimeout(deadline);
      if (!stopping || !processTreeExists(child)) {
        clearTimeout(escalation);
        finishShutdown();
      }
      void shutdown.then(() => resolveExit(code));
    });
  });
  return { stop, exit, isStopping: () => stopping };
}

async function* readTurnOutput(stdout: Readable, isStopping: () => boolean) {
  try {
    yield* iterateJsonlRecords(stdout.setEncoding("utf8"));
  } catch (error) {
    if (
      !isStopping() ||
      (error as NodeJS.ErrnoException).code !== "ERR_STREAM_PREMATURE_CLOSE"
    ) {
      throw error;
    }
  }
}

/**
 * Configuration for CodexOSS provider.
 */
export interface CodexOSSProviderConfig {
  /** Path to codex binary (auto-detected if not specified) */
  codexPath?: string;
  /** Local provider: "ollama" or "lmstudio" */
  localProvider?: "ollama" | "lmstudio";
  /** Request timeout in ms (default: 300000 = 5 minutes) */
  timeout?: number;
  /** Shared installation owner (injectable for deterministic tests). */
  installationCoordinator?: ProviderInstallationCoordinator;
}

/**
 * Codex CLI JSON event types (from --experimental-json output).
 */
interface CodexThreadStarted {
  type: "thread.started";
  thread_id: string;
}

interface CodexTurnStarted {
  type: "turn.started";
}

interface CodexTurnCompleted {
  type: "turn.completed";
  usage: {
    input_tokens: number;
    output_tokens: number;
    cached_input_tokens?: number;
  };
}

interface CodexTurnFailed {
  type: "turn.failed";
  error: { message: string };
}

interface CodexItemEvent {
  type: "item.started" | "item.updated" | "item.completed";
  item: CodexItem;
}

interface CodexErrorEvent {
  type: "error";
  message: string;
}

type CodexEvent =
  | CodexThreadStarted
  | CodexTurnStarted
  | CodexTurnCompleted
  | CodexTurnFailed
  | CodexItemEvent
  | CodexErrorEvent;

interface CodexAgentMessage {
  id: string;
  type: "agent_message";
  text: string;
}

interface CodexReasoning {
  id: string;
  type: "reasoning";
  text: string;
}

interface CodexCommandExecution {
  id: string;
  type: "command_execution";
  command: string;
  aggregated_output: string;
  exit_code?: number;
  status: "in_progress" | "completed" | "failed";
}

interface CodexFileChange {
  id: string;
  type: "file_change";
  changes: Array<{
    path: string;
    kind: "add" | "delete" | "update";
    diff?: string;
  }>;
  status: "completed" | "failed";
}

interface CodexMcpToolCall {
  id: string;
  type: "mcp_tool_call";
  server: string;
  tool: string;
  arguments: unknown;
  result?: unknown;
  error?: { message: string };
  status: "in_progress" | "completed" | "failed";
}

interface CodexWebSearch {
  id: string;
  type: "web_search";
  query: string;
}

interface CodexTodoList {
  id: string;
  type: "todo_list";
  items: Array<{ text: string; completed: boolean }>;
}

interface CodexErrorItem {
  id: string;
  type: "error";
  message: string;
}

type CodexItem =
  | CodexAgentMessage
  | CodexReasoning
  | CodexCommandExecution
  | CodexFileChange
  | CodexMcpToolCall
  | CodexWebSearch
  | CodexTodoList
  | CodexErrorItem;

/**
 * CodexOSS Provider - spawns Codex CLI with --oss for local models.
 */
export class CodexOSSProvider implements AgentProvider {
  readonly supportsNativeResumeSource = true;
  readonly initializesOnFirstMessage = true;
  readonly name = "codex-oss" as const;
  readonly displayName = "CodexOSS";
  readonly supportsPermissionMode = false;
  readonly supportsLaunchPermissionMode = true;
  /**
   * A configured endpoint's model can carry thinking effort, so the control
   * exists at the provider level and each model decides whether it appears.
   * A model nothing describes — every Ollama one, and any endpoint that states
   * nothing — says `supportsAdaptiveThinking: false` and shows no control,
   * which is what this flag being false used to achieve for all of them.
   */
  readonly supportsThinkingToggle = true;
  readonly supportsSlashCommands = false;
  readonly supportsSteering = false;

  private codexPath?: string;
  private getServices: () => readonly GatewayService[] = () => [];
  private readonly catalog = new CodexOssGatewayCatalog(
    () => this.getModelCatalogCacheKey(),
    () => this.codexServices(),
    () => this.getOllamaModels(),
  );
  private readonly installationCoordinator: ProviderInstallationCoordinator;
  private readonly localProvider: "ollama" | "lmstudio";
  private readonly timeout: number;

  constructor(config: CodexOSSProviderConfig = {}) {
    this.codexPath = config.codexPath;
    this.installationCoordinator =
      config.installationCoordinator ?? providerInstallationCoordinator;
    this.localProvider = config.localProvider ?? "ollama";
    this.timeout = config.timeout ?? 300000;
  }

  setCodexPath(codexPath: string | undefined): void {
    this.codexPath = codexPath;
  }

  getModelCatalogCacheKey(): string {
    return codexOssModelCatalogCacheKey(
      codexCli.catalogKey(this.installationCoordinator),
      this.codexServices(),
    );
  }

  /**
   * Check if Codex CLI is installed.
   */
  async isInstalled(): Promise<boolean> {
    return (await this.findCodexPath()) !== null;
  }

  /**
   * Configured endpoints this provider may launch against.
   *
   * CodexOSS started as "Ollama, through Codex". A host that serves models
   * some other way — vLLM, llama.cpp, anything OpenAI-compatible — is reachable
   * by Codex through a model provider entry, so YA passes one at launch rather
   * than requiring Ollama to exist.
   */
  setGatewayServices(services: readonly GatewayService[]): void {
    this.setGatewayServicesGetter(() => services);
  }

  /**
   * Read the configured endpoints at each use rather than at configuration
   * time, so a settings change reaches the next launch without reconfiguring
   * the provider registry.
   */
  setGatewayServicesGetter(getServices: () => readonly GatewayService[]): void {
    this.getServices = getServices;
  }

  /**
   * The endpoints this provider may launch against, in the configured order.
   *
   * The catalog below follows this order, and so does the model picker. Keep it
   * the settings list's own order: Claude Gateway reaches the same endpoints
   * and shows them the same way, and a hoist here — of the default entry or of
   * anything else — would make one provider's picker disagree with the other's
   * for one set of services.
   */
  private codexServices(): readonly GatewayService[] {
    return this.getServices().filter(
      (service) => service.enabled && service.codexEnabled,
    );
  }

  /**
   * Check that something can serve a model: a configured endpoint, or Ollama.
   */
  async isAuthenticated(): Promise<boolean> {
    if (this.codexServices().length > 0) return true;
    // For OSS mode, we just need Ollama running
    if (this.localProvider === "ollama") {
      try {
        await execAsync("ollama list", { timeout: 5000 });
        return true;
      } catch {
        return false;
      }
    }
    // TODO: LMStudio check
    return false;
  }

  /**
   * Get authentication status.
   */
  async getAuthStatus(): Promise<AuthStatus> {
    const installed = await this.isInstalled();
    if (!installed) {
      return { installed: false, authenticated: false, enabled: false };
    }

    const authenticated = await this.isAuthenticated();
    return {
      installed: true,
      authenticated,
      enabled: authenticated,
    };
  }

  /**
   * Models from every configured endpoint, plus Ollama's when it is in use.
   *
   * `unionModelCatalogs` owns how colliding ids are qualified, so a CodexOSS
   * launch and a Claude Gateway launch name their source the same way.
   */
  getAvailableModels(options?: {
    forceRefresh?: boolean;
  }): Promise<ModelInfo[]> {
    return this.catalog.getModels(options?.forceRefresh);
  }

  resolveServiceForModel(model: string | undefined) {
    return this.catalog.resolveRoute(model) ?? undefined;
  }

  async resolveLaunchGatewayRoute(
    model: string | undefined,
    options?: StartSessionOptions,
  ): Promise<CodexOssGatewayRoute | null> {
    const binding = options ? await codexOssResumeBinding(options) : {};
    return this.resolveBoundGatewayRoute(model, {
      ...binding,
      gatewayModelIsNative: options?.gatewayModelIsNative,
    });
  }

  private async resolveBoundGatewayRoute(
    model: string | undefined,
    binding: Pick<
      StartSessionOptions,
      "gatewayServiceId" | "gatewayProviderKey" | "gatewayModelIsNative"
    >,
  ): Promise<CodexOssGatewayRoute | null> {
    for (;;) {
      const generation = this.getModelCatalogCacheKey();
      const boundService = this.boundGatewayService(binding);
      const route = await this.catalog.resolveLaunchRoute(
        model,
        boundService,
        binding.gatewayModelIsNative,
      );
      if (generation === this.getModelCatalogCacheKey()) return route;
    }
  }

  private boundGatewayService({
    gatewayServiceId,
    gatewayProviderKey,
  }: Pick<StartSessionOptions, "gatewayServiceId" | "gatewayProviderKey">):
    | GatewayService
    | undefined {
    if (!gatewayServiceId && !gatewayProviderKey) return undefined;
    const matches = this.codexServices().filter(
      (service) =>
        (!gatewayServiceId || service.id === gatewayServiceId) &&
        (!gatewayProviderKey ||
          codexProviderKey(service) === gatewayProviderKey),
    );
    if (matches.length !== 1) {
      throw new CodexOssGatewayBindingError(
        `CodexOSS session is bound to gateway service ${gatewayServiceId ?? gatewayProviderKey}, which is missing, disabled for Codex OSS, or no longer matches the rollout`,
      );
    }
    return matches[0];
  }

  private serviceById(serviceId: string | undefined) {
    return serviceId
      ? this.codexServices().find((service) => service.id === serviceId)
      : undefined;
  }

  private async getOllamaModels(): Promise<ModelInfo[]> {
    if (this.localProvider !== "ollama") {
      return [];
    }

    try {
      const { stdout } = await execAsync("ollama list", { timeout: 5000 });
      const lines = stdout.trim().split("\n");

      if (lines.length < 2) {
        return [];
      }

      const models: ModelInfo[] = [];
      for (let i = 1; i < lines.length; i++) {
        const line = lines[i];
        if (!line) continue;

        // Parse: NAME ID SIZE MODIFIED
        const parts = line.split(/\s+/);
        if (parts.length >= 3) {
          const name = parts[0] ?? "";
          const sizeNum = Number.parseFloat(parts[2] ?? "0");
          const sizeUnit = parts[3]?.toUpperCase() ?? "";
          let sizeBytes: number | undefined;
          if (sizeUnit === "GB") {
            sizeBytes = Math.round(sizeNum * 1024 * 1024 * 1024);
          } else if (sizeUnit === "MB") {
            sizeBytes = Math.round(sizeNum * 1024 * 1024);
          }

          models.push({
            id: name,
            name: name,
            size: sizeBytes,
            // `ollama list` states a name and a size. Nothing describes the
            // model's reasoning, so it gets no thinking control — the same
            // answer a configured endpoint that describes nothing gets.
            supportsEffort: false,
            supportsAdaptiveThinking: false,
          });
        }
      }

      return models;
    } catch (error) {
      log.debug({ error }, "Failed to get Ollama models");
      return [];
    }
  }

  /**
   * Start a new CodexOSS session.
   */
  async getNewSessionNamespace(cwd: string) {
    return {
      family: "codex" as const,
      storageScope: await nativeStorageScope(
        resolve(
          await realpath(cwd),
          join(
            process.env.CODEX_HOME ||
              join(
                process.platform === "win32" ? userInfo().homedir : homedir(),
                ".codex",
              ),
            "sessions",
          ),
        ),
      ),
    };
  }

  async startSession(options: StartSessionOptions): Promise<AgentSession> {
    const catalogKey = this.getModelCatalogCacheKey();
    const gatewayRoute = await this.launchGatewayRoute(options);
    const installationLease =
      await this.installationCoordinator.acquireRuntimeLease(
        CODEX_INSTALLATION_FAMILY,
      );
    const queue = new MessageQueue();
    const abortController = new AbortController();
    const runtime: CodexOssRuntime = {
      exit: Promise.resolve(null),
    };
    const input = queue[Symbol.asyncIterator]();

    if (options.initialMessage) {
      queue.push(options.initialMessage);
    }

    const sessionIterator = this.runSession(
      options,
      gatewayRoute,
      catalogKey,
      input,
      abortController.signal,
      runtime,
    );
    const iterator = (async function* () {
      try {
        yield* sessionIterator;
      } finally {
        await input.return();
        runtime.stop?.();
        await runtime.exit;
        await installationLease.release();
      }
    })();

    return {
      iterator,
      queue,
      abort: async () => {
        abortController.abort();
        await input.return();
        runtime.stop?.();
        await runtime.exit;
        await installationLease.release();
      },
      ...(gatewayRoute
        ? {
            gatewayServiceId: gatewayRoute.serviceId,
            gatewayModelId: gatewayRoute.modelId,
          }
        : {}),
      setSessionOptions: async (requested) =>
        inactiveProviderSessionOptionsResult(
          requested,
          "The Codex OSS CLI adapter exposes no automatic title, recap, progress-summary, or prompt-suggestion generator",
        ),
      get pid() {
        return runtime.process?.pid;
      },
    };
  }

  /**
   * The route a launch was handed by the server process, else the one this
   * process resolves now. Either way it is decided once, for every turn.
   */
  private async launchGatewayRoute(
    options: StartSessionOptions,
  ): Promise<CodexOssGatewayRoute | null> {
    if (options.gatewayRoute === undefined) {
      return this.resolveLaunchGatewayRoute(options.model, options);
    }
    const bound = this.boundGatewayService(
      await codexOssResumeBinding(options),
    );
    if (bound && bound.id !== options.gatewayRoute?.serviceId) {
      throw new CodexOssGatewayBindingError(
        `CodexOSS launch route does not match the session's bound service ${bound.id}`,
      );
    }
    if (options.gatewayRoute) {
      this.boundGatewayService({
        gatewayServiceId: options.gatewayRoute.serviceId,
      });
    }
    return options.gatewayRoute;
  }

  /**
   * Main session loop - uses `codex exec` for first turn, then `codex exec resume`
   * for subsequent turns.
   *
   * Important: Models must have sufficient context window (32K+ recommended) since
   * Codex's system prompt is ~5-6K tokens. With default 4K context, Ollama truncates
   * the prompt and loses conversation history.
   *
   * Create models with larger context via Modelfile:
   *   FROM qwen2.5-coder:32b-instruct-q4_K_M
   *   PARAMETER num_ctx 32768
   */
  private async *runSession(
    options: StartSessionOptions,
    gatewayRoute: CodexOssGatewayRoute | null,
    catalogKey: string,
    input: AsyncIterable<QueuedSDKUserMessage>,
    signal: AbortSignal,
    runtime: CodexOssRuntime,
  ): AsyncIterableIterator<SDKMessage> {
    if (signal.aborted) return;
    const codexPath = await this.findCodexPath(true);
    if (signal.aborted) return;
    if (!codexPath) {
      yield {
        type: "error",
        error: "Codex CLI not found",
      } as SDKMessage;
      return;
    }
    let route: CodexModelRoute = gatewayRoute ?? {
      modelId: options.model ?? "",
    };

    let currentSessionId = options.resumeSessionId ?? "";
    let initEmitted = !!options.resumeSessionId;

    // Turn counter for generating unique UUIDs per turn
    let turnNumber = 0;

    // Accumulator for streaming tokens within a turn
    // Codex-oss emits each token as a separate item with incrementing IDs,
    // but we want to merge them into a single message per response
    let accumulatedText = "";
    let accumulatedThinking = "";

    // If resuming, emit init immediately
    if (options.resumeSessionId) {
      yield {
        type: "system",
        subtype: "init",
        session_id: currentSessionId,
        cwd: options.cwd,
      } as SDKMessage;
    }

    const messageGen = input;
    let isFirstNewMessage = !options.resumeSessionId;
    for await (const message of messageGen) {
      if (signal.aborted) break;

      let userPrompt = extractCodexOssUserText(message);
      if (!userPrompt) continue;

      // Prepend global instructions to the first message of new sessions
      if (isFirstNewMessage && options.globalInstructions) {
        userPrompt = `[Global context]\n${options.globalInstructions}\n\n---\n\n${userPrompt}`;
      }
      isFirstNewMessage = false;

      // A first exec turn has no native identity until thread.started. Never
      // expose a fabricated pending id to the identity owner.
      const userMessage = {
        type: "user",
        uuid: message.uuid,
        message: { role: "user", content: userPrompt },
      };
      if (currentSessionId)
        yield { ...userMessage, session_id: currentSessionId } as SDKMessage;

      if (signal.aborted) break;

      // Increment turn number and reset accumulators for this new turn
      turnNumber++;
      accumulatedText = "";
      accumulatedThinking = "";

      // Build CLI arguments - use resume for subsequent turns
      const isFirstTurn = turnNumber === 1 && !options.resumeSessionId;
      if (route.serviceId && catalogKey !== this.getModelCatalogCacheKey()) {
        try {
          const serviceId = route.serviceId;
          do {
            catalogKey = this.getModelCatalogCacheKey();
            route = (await this.resolveBoundGatewayRoute(route.modelId, {
              gatewayServiceId: serviceId,
              gatewayModelIsNative: true,
            }))!;
          } while (
            catalogKey !== this.getModelCatalogCacheKey() &&
            !signal.aborted
          );
        } catch (error) {
          yield {
            type: "error",
            session_id: currentSessionId,
            error: error instanceof Error ? error.message : String(error),
          } as SDKMessage;
          return;
        }
        if (signal.aborted) break;
      }
      const args = isFirstTurn
        ? this.buildFirstTurnArgs(options, route)
        : this.buildResumeTurnArgs(
            options,
            route,
            currentSessionId,
            userPrompt,
          );

      // Spawn codex process
      let codexProcess: ChildProcess;
      let processError: Error | undefined;
      let lifecycle: ReturnType<typeof watchTurn>;
      let timeoutError: string | undefined;
      const serviceTimeout = this.serviceById(
        route.serviceId,
      )?.codexTurnTimeoutSeconds;
      const timeoutMs =
        serviceTimeout === undefined ? this.timeout : serviceTimeout * 1000;
      try {
        log.debug(
          {
            args,
            cwd: options.cwd,
            turnNumber,
            isFirstTurn,
            sessionId: currentSessionId,
          },
          isFirstTurn
            ? "Spawning codex exec --oss"
            : "Spawning codex exec resume",
        );
        codexProcess = spawn(codexPath, args, {
          cwd: options.cwd,
          stdio: ["pipe", "pipe", "pipe"],
          // A non-exec originator keeps these runs listed; plain `codex exec`
          // rollouts are hidden as scripted runs.
          env: {
            ...stripYaControlPlaneCredentials(process.env),
            CODEX_INTERNAL_ORIGINATOR_OVERRIDE: "yep-anywhere",
          },
          shell: process.platform === "win32",
          ...processTreeSpawnOptions,
        });
        lifecycle = watchTurn(codexProcess, timeoutMs, () => {
          timeoutError = `Codex OSS turn timed out after ${timeoutMs / 1000} seconds`;
        });
        runtime.process = codexProcess;
        runtime.stop = lifecycle.stop;
        runtime.exit = lifecycle.exit;
        codexProcess.once("error", (error) => {
          processError = error;
        });
        codexProcess.stdin?.on("error", (error) => {
          processError = error;
          lifecycle.stop();
        });

        // For first turn, send prompt via stdin
        // For resume, prompt is passed as argument
        if (isFirstTurn && codexProcess.stdin) {
          codexProcess.stdin.write(userPrompt);
          codexProcess.stdin.end();
        } else if (codexProcess.stdin) {
          codexProcess.stdin.end();
        }
      } catch (error) {
        yield {
          type: "error",
          session_id: currentSessionId,
          error: `Failed to spawn Codex: ${error instanceof Error ? error.message : String(error)}`,
        } as SDKMessage;
        return;
      }

      signal.addEventListener("abort", lifecycle.stop);

      try {
        if (!codexProcess.stdout) {
          yield {
            type: "error",
            session_id: currentSessionId,
            error: "Codex process has no stdout",
          } as SDKMessage;
          return;
        }

        const lines = readTurnOutput(codexProcess.stdout, lifecycle.isStopping);

        // Collect stderr for debugging
        let stderr = "";
        codexProcess.stderr?.setEncoding("utf8");
        codexProcess.stderr?.on("data", (chunk: string) => {
          stderr += chunk;
        });

        for await (const { line } of lines) {
          if (signal.aborted) break;

          // Both new and resumed exec turns use the native JSONL event protocol.
          const event = this.parseEvent(line);
          if (event) {
            // Update session ID from thread.started (only on first turn)
            if (event.type === "thread.started") {
              if (
                options.nativeResumeSource &&
                event.thread_id !== options.resumeSessionId
              ) {
                throw new Error(
                  "Codex OSS continuation opened a different native thread",
                );
              }
              log.debug(
                { threadId: event.thread_id, turnNumber },
                "Captured thread_id from thread.started",
              );
              currentSessionId = event.thread_id;
              if (!initEmitted) {
                initEmitted = true;
                yield {
                  type: "system",
                  subtype: "init",
                  session_id: currentSessionId,
                  cwd: options.cwd,
                } as SDKMessage;
              }
              if (isFirstTurn)
                yield {
                  ...userMessage,
                  session_id: currentSessionId,
                } as SDKMessage;
              continue;
            }

            // Exec owns one immutable prompt per child. Its native turn-start
            // event proves acceptance; our earlier user echo does not.
            if (
              event.type === "turn.started" &&
              currentSessionId &&
              message.uuid
            ) {
              options.onNativeInputConsumed?.(currentSessionId, message.uuid);
            }

            // Handle item events specially to accumulate streaming tokens
            // Codex-oss emits each token as a separate item with incrementing IDs,
            // but we want to merge agent_message tokens into a single message
            if (
              event.type === "item.started" ||
              event.type === "item.updated" ||
              event.type === "item.completed"
            ) {
              const item = event.item;

              // For agent_message, accumulate text and emit with stable UUID
              if (item.type === "agent_message") {
                accumulatedText += item.text;
                yield {
                  type: "assistant",
                  session_id: currentSessionId,
                  uuid: `response-turn${turnNumber}`,
                  message: { role: "assistant", content: accumulatedText },
                } as SDKMessage;
                continue;
              }

              // For reasoning, accumulate thinking and emit with stable UUID
              if (item.type === "reasoning") {
                accumulatedThinking += item.text;
                yield {
                  type: "assistant",
                  session_id: currentSessionId,
                  uuid: `thinking-turn${turnNumber}`,
                  message: {
                    role: "assistant",
                    content: [
                      { type: "thinking", thinking: accumulatedThinking },
                    ],
                  },
                } as SDKMessage;
                continue;
              }

              // For other item types (tool calls, etc.), use per-turn unique UUID
              const messages = this.convertItemToSDKMessages(
                item,
                currentSessionId,
                `${item.id}-turn${turnNumber}`,
                event.type === "item.completed",
              );
              for (const msg of messages) {
                yield msg;
              }
              continue;
            }

            // Convert other events to SDKMessages
            const messages = this.convertEventToSDKMessages(
              event,
              currentSessionId,
            );
            for (const msg of messages) {
              yield msg;
            }
          }
        }

        // Wait for exit
        const exitCode = await runtime.exit;

        if (timeoutError) {
          log.warn({ timeoutMs }, timeoutError);
          yield {
            type: "error",
            session_id: currentSessionId,
            error: timeoutError,
          } as SDKMessage;
        } else if (exitCode !== 0 && stderr) {
          log.warn(
            { exitCode, stderr: stderr.slice(0, 500) },
            "Codex exited with error",
          );
        }

        // Emit result
        yield {
          type: "result",
          session_id: currentSessionId,
          ...(timeoutError || exitCode !== 0 || processError
            ? {
                error:
                  timeoutError ??
                  processError?.message ??
                  (stderr.trim().slice(0, 2000) ||
                    `Codex exited with status ${exitCode}`),
              }
            : {}),
        } as SDKMessage;
      } finally {
        signal.removeEventListener("abort", lifecycle.stop);
        lifecycle.stop();
      }
    }
  }

  /**
   * Build CLI arguments for first turn: `codex exec --oss --json ...`
   */
  private buildFirstTurnArgs(
    options: StartSessionOptions,
    route: CodexModelRoute,
  ): string[] {
    const service = this.serviceById(route.serviceId);
    const args: string[] = service
      ? // A configured endpoint replaces `--oss`, which only ever meant
        // "whichever local provider Codex is configured for".
        [
          "exec",
          ...buildCodexOssServiceLaunchArgs(service),
          "--json",
          "--skip-git-repo-check",
        ]
      : [
          "exec",
          "--oss",
          "--local-provider",
          this.localProvider,
          "--json",
          "--skip-git-repo-check",
        ];

    if (route.modelId) {
      args.push("--model", route.modelId);
    }
    args.push(...buildCodexOssModelArgs(options, service, route));

    args.push(...this.sandboxArgs(options));

    return args;
  }

  private sandboxArgs(options: StartSessionOptions): string[] {
    return [
      "-s",
      options.permissionMode === "bypassPermissions"
        ? "danger-full-access"
        : "workspace-write",
    ];
  }

  /**
   * Build CLI arguments for subsequent turns: `codex exec resume <session_id> <prompt> -c ...`
   *
   * The audited CLI accepts global --json on resume. Keep every turn on the
   * same event protocol; human-readable headings are not a response boundary.
   * Provider selection still uses -c because resume has no --oss option.
   */
  private buildResumeTurnArgs(
    options: StartSessionOptions,
    route: CodexModelRoute,
    sessionId: string,
    prompt: string,
  ): string[] {
    const service = this.serviceById(route.serviceId);
    const args: string[] = [
      "exec",
      // Resume reloads configuration rather than inheriting the previous
      // turn's sandbox. Keep the launch policy explicit before the subcommand.
      ...this.sandboxArgs(options),
      "resume",
      sessionId,
      prompt,
      "--json",
      "--skip-git-repo-check",
      ...(service
        ? buildCodexOssServiceLaunchArgs(service)
        : ["-c", `model_provider=${tomlString(this.localProvider)}`]),
    ];

    if (route.modelId) {
      args.push("-c", `model=${tomlString(route.modelId)}`);
    }
    args.push(...buildCodexOssModelArgs(options, service, route));

    return args;
  }

  /**
   * Parse a JSON line from CLI output.
   */
  private parseEvent(line: string): CodexEvent | null {
    const trimmed = line.trim();
    if (!trimmed?.startsWith("{")) {
      return null;
    }

    try {
      return JSON.parse(trimmed) as CodexEvent;
    } catch {
      log.debug({ line: trimmed.slice(0, 100) }, "Failed to parse event");
      return null;
    }
  }

  /**
   * Convert Codex event to SDKMessage(s).
   */
  private convertEventToSDKMessages(
    event: CodexEvent,
    sessionId: string,
  ): SDKMessage[] {
    switch (event.type) {
      case "turn.started":
        return [];

      case "turn.completed":
        return [
          {
            type: "system",
            subtype: "turn_complete",
            session_id: sessionId,
            usage: {
              input_tokens: event.usage.input_tokens,
              output_tokens: event.usage.output_tokens,
              cached_input_tokens: event.usage.cached_input_tokens,
            },
          } as SDKMessage,
        ];

      case "turn.failed":
        return [
          {
            type: "error",
            session_id: sessionId,
            error: event.error.message,
          } as SDKMessage,
        ];

      // item.started, item.updated, item.completed are handled in runSession
      // to support token accumulation with stable UUIDs

      case "error":
        return [
          {
            type: "error",
            session_id: sessionId,
            error: event.message,
          } as SDKMessage,
        ];

      default:
        return [];
    }
  }

  /**
   * Convert a Codex item to SDKMessage(s).
   * UUID is passed in to ensure uniqueness across turns.
   */
  private convertItemToSDKMessages(
    item: CodexItem,
    sessionId: string,
    uuid: string,
    isComplete: boolean,
  ): SDKMessage[] {
    switch (item.type) {
      // reasoning and agent_message are handled by accumulator in runSession
      case "reasoning":
        return [
          {
            type: "assistant",
            session_id: sessionId,
            uuid,
            message: {
              role: "assistant",
              content: [{ type: "thinking", thinking: item.text }],
            },
          } as SDKMessage,
        ];

      case "agent_message":
        return [
          {
            type: "assistant",
            session_id: sessionId,
            uuid,
            message: { role: "assistant", content: item.text },
          } as SDKMessage,
        ];

      case "command_execution": {
        const normalizedInvocation = normalizeCodexToolInvocation("Bash", {
          command: item.command,
        });
        const toolContext: CodexToolCallContext = {
          toolName: normalizedInvocation.toolName,
          input: normalizedInvocation.input,
          readShellInfo: normalizedInvocation.readShellInfo,
          writeShellInfo: normalizedInvocation.writeShellInfo,
        };
        const messages: SDKMessage[] = [
          {
            type: "assistant",
            session_id: sessionId,
            uuid,
            message: {
              role: "assistant",
              content: [
                {
                  type: "tool_use",
                  id: item.id,
                  name: normalizedInvocation.toolName,
                  input: normalizedInvocation.input,
                  ...(normalizedInvocation.displayActions
                    ? { _displayActions: normalizedInvocation.displayActions }
                    : {}),
                },
              ],
            },
          } as SDKMessage,
        ];

        if (isComplete && item.status !== "in_progress") {
          const normalizedResult = normalizeCodexCommandExecutionOutput(
            {
              aggregatedOutput: item.aggregated_output,
              exitCode: item.exit_code,
              status: item.status,
            },
            toolContext,
          );
          const toolResultBlock: {
            type: "tool_result";
            tool_use_id: string;
            content: string;
            is_error?: boolean;
          } = {
            type: "tool_result",
            tool_use_id: item.id,
            content: normalizedResult.content,
          };
          if (normalizedResult.isError) {
            toolResultBlock.is_error = true;
          }

          messages.push({
            type: "user",
            session_id: sessionId,
            message: {
              role: "user",
              content: [toolResultBlock],
            },
            ...(normalizedResult.structured !== undefined
              ? { toolUseResult: normalizedResult.structured }
              : {}),
          } as SDKMessage);
        }

        return messages;
      }

      case "file_change": {
        const changesSummary = item.changes
          .map((c) => `${c.kind}: ${c.path}`)
          .join("\n");
        const editInput: Record<string, unknown> = {
          changes: item.changes,
        };
        const singlePath = item.changes[0]?.path;
        if (singlePath && item.changes.length === 1) {
          editInput.file_path = singlePath;
        }

        return [
          {
            type: "assistant",
            session_id: sessionId,
            uuid,
            message: {
              role: "assistant",
              content: [
                {
                  type: "tool_use",
                  id: item.id,
                  name: "Edit",
                  input: editInput,
                },
              ],
            },
          } as SDKMessage,
          ...(isComplete
            ? [
                {
                  type: "user",
                  session_id: sessionId,
                  message: {
                    role: "user",
                    content: [
                      {
                        type: "tool_result",
                        tool_use_id: item.id,
                        ...(item.status !== "completed"
                          ? { is_error: true }
                          : {}),
                        content:
                          item.status === "completed"
                            ? `File changes applied:\n${changesSummary}`
                            : `File changes failed:\n${changesSummary}`,
                      },
                    ],
                  },
                } as SDKMessage,
              ]
            : []),
        ];
      }

      case "mcp_tool_call": {
        const messages: SDKMessage[] = [
          {
            type: "assistant",
            session_id: sessionId,
            uuid,
            message: {
              role: "assistant",
              content: [
                {
                  type: "tool_use",
                  id: item.id,
                  name: `${item.server}:${item.tool}`,
                  input: item.arguments,
                },
              ],
            },
          } as SDKMessage,
        ];

        if (isComplete && item.status !== "in_progress") {
          messages.push({
            type: "user",
            session_id: sessionId,
            message: {
              role: "user",
              content: [
                {
                  type: "tool_result",
                  tool_use_id: item.id,
                  content:
                    item.status === "completed"
                      ? JSON.stringify(item.result)
                      : item.error?.message || "MCP tool call failed",
                },
              ],
            },
          } as SDKMessage);
        }

        return messages;
      }

      case "web_search":
        return [
          {
            type: "assistant",
            session_id: sessionId,
            uuid,
            message: {
              role: "assistant",
              content: [
                {
                  type: "tool_use",
                  id: item.id,
                  name: "WebSearch",
                  input: { query: item.query },
                },
              ],
            },
          } as SDKMessage,
        ];

      case "todo_list":
        return [
          {
            type: "system",
            subtype: "todo_list",
            session_id: sessionId,
            uuid,
            items: item.items,
          } as SDKMessage,
        ];

      case "error":
        return [
          {
            type: "error",
            session_id: sessionId,
            uuid,
            error: item.message,
          } as SDKMessage,
        ];

      default:
        return [];
    }
  }

  /**
   * Find codex binary path.
   */
  private async findCodexPath(verify = false): Promise<string | null> {
    const resolve = verify ? codexCli.launch : codexCli.find;
    return resolve(this.codexPath, this.installationCoordinator);
  }
}

/**
 * Default CodexOSS provider instance.
 */
export const codexOSSProvider = new CodexOSSProvider();
