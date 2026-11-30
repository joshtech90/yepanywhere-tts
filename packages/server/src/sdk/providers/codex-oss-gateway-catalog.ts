import {
  DEFAULT_GATEWAY_SERVICE_MODEL_LIMIT,
  codexProviderKey,
  gatewayModelEffort,
  gatewayServiceDisplayName,
  nearestGatewayEffortLevel,
  qualifiedGatewayModelId,
  tomlString,
  parseGatewayModelId,
  unionModelCatalogs,
  type ModelCatalogRoute,
  type EffortLevel,
  type GatewayEndpointEffortProbe,
  type GatewayModelEffort,
  type GatewayService,
  type ModelInfo,
} from "@yep-anywhere/shared";
import { advertisedGatewayEffort } from "../../services/gateway-catalog-effort.js";
import {
  gatewayEffortProbeCache,
  probeServiceEffort,
} from "../../services/GatewayEffortProbe.js";
import { getLogger } from "../../logging/logger.js";
import type { StartSessionOptions } from "./types.js";

/** OpenAI-compatible `/v1/models` row shape read by CodexOSS gateway services. */
export interface CodexOssServiceCatalogRow {
  id?: unknown;
  max_model_len?: unknown;
  input_token_limit?: unknown;
  output_token_limit?: unknown;
  context_window?: unknown;
  context_length?: unknown;
  thinking_levels?: unknown;
  supported_reasoning_levels?: unknown;
  capabilities?: {
    limits?: {
      max_context_window_tokens?: unknown;
    };
    supports?: {
      reasoning_effort?: unknown;
    };
  };
}

type CatalogModel = { model: ModelInfo; effort?: GatewayModelEffort };

function positiveFiniteNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value) && value > 0
    ? value
    : undefined;
}

/**
 * Identity of the Codex CLI installation plus active CodexOSS gateway services
 * for `/api/providers` catalog cache invalidation.
 */
export function codexOssModelCatalogCacheKey(
  cliCatalogKey: string,
  services: readonly GatewayService[],
): string {
  if (services.length === 0) {
    return cliCatalogKey;
  }
  return `${cliCatalogKey}:${gatewayEffortProbeCache.isEnabled()}:${JSON.stringify(
    services.map((service) => [
      service.label,
      service.shortName,
      ...serviceCatalogSettings(service),
    ]),
  )}`;
}

function serviceCatalogSettings(service: GatewayService) {
  return [
    service.id,
    service.url,
    service.codexWireApi,
    service.contextWindowTokens,
    service.maxOutputTokens,
    service.maxModels,
    service.effortLevels,
    service.defaultEffortLevel,
  ];
}

/**
 * Resolve one model's context window from service config first, then common
 * OpenAI-compatible catalog fields.
 */
export function readCodexOssServiceModelContextWindow(
  service: GatewayService,
  row: CodexOssServiceCatalogRow,
): number | undefined {
  const input = positiveFiniteNumber(row.input_token_limit);
  const output = positiveFiniteNumber(row.output_token_limit);
  return (
    positiveFiniteNumber(service.contextWindowTokens) ??
    positiveFiniteNumber(row.capabilities?.limits?.max_context_window_tokens) ??
    positiveFiniteNumber(row.max_model_len) ??
    positiveFiniteNumber(row.context_window) ??
    positiveFiniteNumber(row.context_length) ??
    (input && output ? (positiveFiniteNumber(input + output) ?? input) : input)
  );
}

/**
 * What one of a service's models offers by way of thinking effort.
 */
function resolveCodexOssServiceModelEffort(
  service: GatewayService,
  modelId: string,
  catalog: {
    advertisedLevels?: readonly EffortLevel[];
    advertisedNoThinking?: boolean;
    probed?: GatewayEndpointEffortProbe;
  } = {},
): GatewayModelEffort | undefined {
  if (catalog.advertisedNoThinking && !catalog.advertisedLevels?.length) {
    return service.effortLevels?.length
      ? {
          ...gatewayModelEffort({
            modelId,
            configuredLevels: service.effortLevels,
            configuredDefaultLevel: service.defaultEffortLevel,
          })!,
          noThinking: true,
        }
      : { levels: [], noThinking: true };
  }
  const effort = gatewayModelEffort({
    modelId,
    ...(service.effortLevels === undefined
      ? {}
      : { configuredLevels: service.effortLevels }),
    ...(service.defaultEffortLevel === undefined
      ? {}
      : { configuredDefaultLevel: service.defaultEffortLevel }),
    ...(catalog.advertisedLevels?.length
      ? { advertisedLevels: catalog.advertisedLevels }
      : {}),
    ...(catalog.probed ? { probed: catalog.probed } : {}),
  });
  if (!effort) return undefined;
  if (catalog.advertisedNoThinking && !effort.noThinking) {
    return { ...effort, noThinking: true };
  }
  return effort;
}

/**
 * Parse the advertised models and their launch settings together.
 */
function parseCodexOssServiceModels(
  service: GatewayService,
  rows: readonly CodexOssServiceCatalogRow[],
  probed: ReadonlyMap<string, GatewayEndpointEffortProbe>,
): CatalogModel[] {
  const limit = service.maxModels ?? DEFAULT_GATEWAY_SERVICE_MODEL_LIMIT;
  const models = new Map<string, CatalogModel>();

  for (const row of rows) {
    if (models.size >= limit) break;
    const id = typeof row?.id === "string" ? row.id.trim() : "";
    if (!id || models.has(id)) continue;
    const contextWindow = readCodexOssServiceModelContextWindow(service, row);
    const advertised = advertisedGatewayEffort(row);
    const modelProbe = probed.get(id);
    const effort = resolveCodexOssServiceModelEffort(service, id, {
      advertisedLevels: advertised.levels,
      advertisedNoThinking: advertised.noThinking,
      ...(modelProbe ? { probed: modelProbe } : {}),
    });

    models.set(id, {
      effort,
      model: {
        id,
        name: id,
        ...(contextWindow === undefined ? {} : { contextWindow }),
        ...(effort
          ? {
              supportsEffort: effort.levels.length > 0,
              supportedEffortLevels: effort.levels,
              supportedReasoningEfforts: [
                ...(effort.noThinking ? [{ reasoningEffort: "none" }] : []),
                ...effort.levels.map((reasoningEffort) => ({
                  reasoningEffort,
                })),
              ],
              ...(effort.defaultLevel
                ? {
                    defaultEffortLevel: effort.defaultLevel,
                    defaultReasoningEffort: effort.defaultLevel,
                  }
                : {}),
              supportsAdaptiveThinking: true,
            }
          : {
              supportsEffort: false,
              supportsAdaptiveThinking: false,
            }),
      },
    });
  }

  return [...models.values()];
}

interface CatalogSnapshot {
  models: ModelInfo[];
  routes: ReadonlyMap<string, ModelCatalogRoute<string | undefined>>;
  facts: ReadonlyMap<string, CatalogModel>;
  byService: ReadonlyMap<string, ServiceCatalog>;
}

interface ServiceCatalog {
  key: string;
  models: CatalogModel[];
}

export class CodexOssGatewayBindingError extends Error {}

interface CatalogRead {
  complete: boolean;
  result: Promise<void>;
}

interface CatalogGeneration {
  key: string;
  snapshot?: CatalogSnapshot;
  read?: CatalogRead;
}

export class CodexOssGatewayCatalog {
  private generation?: CatalogGeneration;
  private lastSnapshot?: CatalogSnapshot;

  constructor(
    private readonly getKey: () => string,
    private readonly getServices: () => readonly GatewayService[],
    private readonly getLocalModels: () => Promise<ModelInfo[]>,
  ) {}

  private currentGeneration(): CatalogGeneration {
    const key = this.getKey();
    if (this.generation?.key !== key) this.generation = { key };
    return this.generation;
  }

  async getModels(forceRefresh = false): Promise<ModelInfo[]> {
    for (;;) {
      const generation = this.currentGeneration();
      let read = generation.read;
      if (!read || read.complete || forceRefresh) {
        const next: CatalogRead = {
          complete: false,
          result: this.read(
            generation,
            () =>
              generation === this.currentGeneration() &&
              generation.read === next,
          ).finally(() => {
            next.complete = true;
          }),
        };
        read = generation.read = next;
      }
      await read.result;
      if (
        generation === this.currentGeneration() &&
        generation.read === read &&
        generation.snapshot
      ) {
        return generation.snapshot.models;
      }
      const current = this.currentGeneration();
      if (current.snapshot && current.read?.complete)
        return current.snapshot.models;
      forceRefresh = false;
    }
  }

  private async read(
    generation: CatalogGeneration,
    isCurrent: () => boolean,
  ): Promise<void> {
    const services = this.getServices();
    const probingEnabled = gatewayEffortProbeCache.isEnabled();
    const catalogs = await Promise.all(
      services.map(async (service) => ({
        serviceId: service.id,
        key: JSON.stringify([
          probingEnabled,
          ...serviceCatalogSettings(service),
        ]),
        current: await readServiceModels(service, isCurrent),
      })),
    );
    if (!isCurrent()) return;
    const local = services.length === 0 ? await this.getLocalModels() : [];
    if (!isCurrent()) return;

    const previous = this.lastSnapshot;
    const byService = new Map<string, ServiceCatalog>();
    const facts = new Map<string, CatalogModel>();
    const sources: Array<{
      serviceId: string | undefined;
      models: ModelInfo[];
    }> = [{ serviceId: undefined, models: local }];
    const unavailable = new Set<string>();
    for (const { serviceId, key, current } of catalogs) {
      const retained = previous?.byService.get(serviceId);
      const catalog = current
        ? { key, models: current }
        : retained?.key === key
          ? retained
          : undefined;
      if (catalog) {
        byService.set(serviceId, catalog);
        for (const model of catalog.models) {
          facts.set(qualifiedGatewayModelId(serviceId, model.model.id), model);
        }
      }
      if (current) {
        sources.push({
          serviceId,
          models: current.map(({ model }) => model),
        });
      } else if (catalog) {
        unavailable.add(serviceId);
      }
    }
    const { models, routes } = unionModelCatalogs(sources);
    for (const [id, route] of previous?.routes ?? []) {
      if (
        route.serviceId &&
        unavailable.has(route.serviceId) &&
        !routes.has(id)
      ) {
        routes.set(id, route);
      }
    }
    generation.snapshot = this.lastSnapshot = {
      models,
      routes,
      facts,
      byService,
    };
  }

  private modelRoute(
    model: string,
    snapshot: CatalogSnapshot | undefined,
    boundService?: GatewayService,
    modelIsNative?: boolean,
  ): ModelCatalogRoute<string | undefined> | null {
    if (boundService) {
      const serviceId = boundService.id;
      if (modelIsNative) return { serviceId, modelId: model };
      const routed = snapshot?.routes.get(model);
      if (routed?.serviceId === serviceId) return routed;
      if (snapshot?.facts.has(qualifiedGatewayModelId(serviceId, model))) {
        return { serviceId, modelId: model };
      }
      const qualified = this.parseModelId(model);
      if (qualified && qualified.serviceId !== serviceId) {
        throw new CodexOssGatewayBindingError(
          `CodexOSS model ${model} does not belong to the session's bound service ${serviceId}`,
        );
      }
      return qualified ?? { serviceId, modelId: model };
    }
    return snapshot?.routes.get(model) ?? this.parseModelId(model);
  }

  private parseModelId(model: string): ModelCatalogRoute | null {
    return parseGatewayModelId(model, (id) =>
      this.getServices().some((service) => service.id === id),
    );
  }

  resolveRoute(
    model: string | undefined,
    boundService?: GatewayService,
    modelIsNative?: boolean,
  ): CodexOssGatewayRoute | null {
    const snapshot = this.currentGeneration().snapshot;
    if (!model && !boundService) return null;
    const route = this.modelRoute(
      model ?? "",
      snapshot,
      boundService,
      modelIsNative,
    );
    if (!route?.serviceId) return null;
    const facts = snapshot?.facts.get(
      qualifiedGatewayModelId(route.serviceId, route.modelId),
    );
    const service =
      boundService ??
      this.getServices().find(({ id }) => id === route.serviceId);
    const contextWindow =
      facts?.model.contextWindow ?? service?.contextWindowTokens;
    const effort = facts?.effort;
    return {
      serviceId: route.serviceId,
      modelId: route.modelId,
      ...(contextWindow === undefined ? {} : { contextWindow }),
      ...(effort === undefined ? {} : { effort }),
    };
  }

  async resolveLaunchRoute(
    model: string | undefined,
    boundService?: GatewayService,
    modelIsNative?: boolean,
  ): Promise<CodexOssGatewayRoute | null> {
    if (model && this.getServices().length) {
      const { snapshot, read } = this.currentGeneration();
      const known = boundService
        ? snapshot?.facts.has(
            qualifiedGatewayModelId(boundService.id, model),
          ) ||
          (!modelIsNative &&
            snapshot?.routes.get(model)?.serviceId === boundService.id)
        : snapshot?.routes.has(model);
      if (!known) await this.getModels(read?.complete);
    }
    return this.resolveRoute(model, boundService, modelIsNative);
  }
}

export interface CodexOssGatewayRoute extends ModelCatalogRoute {
  contextWindow?: number;
  effort?: GatewayModelEffort;
}

async function readServiceModels(
  service: GatewayService,
  isCurrent: () => boolean,
): Promise<CatalogModel[] | undefined> {
  try {
    const response = await fetch(`${service.url}/v1/models`, {
      signal: AbortSignal.timeout(5000),
    });
    if (!isCurrent() || !response.ok) return undefined;
    const payload = (await response.json()) as {
      data?: CodexOssServiceCatalogRow[];
    };
    if (!isCurrent() || !Array.isArray(payload.data)) return undefined;
    const probed = await probeServiceEffort(service, service.url, payload);
    if (!isCurrent()) return undefined;
    return parseCodexOssServiceModels(service, payload.data, probed);
  } catch (error) {
    getLogger().debug(
      { error, serviceId: service.id, url: service.url },
      "Failed to read CodexOSS service models",
    );
    return undefined;
  }
}

/**
 * Build the `-c model_reasoning_effort=...` override for a gateway-backed turn.
 */
function buildCodexOssReasoningEffortArgs(
  options: StartSessionOptions,
  service: GatewayService | undefined,
  modelId: string,
  cachedEffort: GatewayModelEffort | undefined,
): string[] {
  if (!service) return [];
  const effort =
    cachedEffort ?? resolveCodexOssServiceModelEffort(service, modelId);
  if (!effort) return [];
  if (options.thinking?.type === "disabled") {
    const level = effort.noThinking ? "none" : effort.levels[0];
    return level ? ["-c", `model_reasoning_effort=${tomlString(level)}`] : [];
  }
  if (!options.effort) return [];
  const level = nearestGatewayEffortLevel(effort, options.effort);
  return level ? ["-c", `model_reasoning_effort=${tomlString(level)}`] : [];
}

/**
 * Codex config overrides that point a launch at a configured endpoint without
 * touching the user's `~/.codex/config.toml`.
 */
export function buildCodexOssServiceLaunchArgs(
  service: GatewayService,
): string[] {
  const key = codexProviderKey(service);
  return [
    "-c",
    `model_providers.${key}.name=${tomlString(gatewayServiceDisplayName(service))}`,
    "-c",
    `model_providers.${key}.base_url=${tomlString(`${service.url}/v1`)}`,
    "-c",
    `model_providers.${key}.wire_api=${tomlString(service.codexWireApi)}`,
    ...(service.codexTurnTimeoutSeconds === undefined
      ? []
      : [
          "-c",
          `model_providers.${key}.stream_idle_timeout_ms=${service.codexTurnTimeoutSeconds * 1000}`,
        ]),
    "-c",
    `model_provider=${tomlString(key)}`,
  ];
}

export function buildCodexOssModelArgs(
  options: StartSessionOptions,
  service: GatewayService | undefined,
  route: Pick<CodexOssGatewayRoute, "modelId" | "contextWindow" | "effort">,
): string[] {
  const contextWindow = Math.trunc(route.contextWindow ?? 0);
  return [
    ...(Number.isFinite(contextWindow) && contextWindow > 0
      ? ["-c", `model_context_window=${contextWindow}`]
      : []),
    ...buildCodexOssReasoningEffortArgs(
      options,
      service,
      route.modelId,
      route.effort,
    ),
  ];
}
