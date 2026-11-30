import type {
  EffortLevel,
  PermissionMode,
  ThinkingConfig,
} from "@yep-anywhere/shared";
import type { ProviderName, StartSessionOptions } from "./types.js";

export interface HostedProviderReattachSpec {
  /** Public binding identity only; credentials remain on the private launch channel. */
  routerBindingId?: string;
  permissionMode?: PermissionMode;
  model?: string;
  serviceTier?: string;
  thinking?: ThinkingConfig;
  effort?: EffortLevel;
  clientName?: string;
  executor?: string;
  sandboxLevel?: StartSessionOptions["sessionSandboxOptions"] extends infer T
    ? T extends { level: infer L }
      ? L
      : never
    : never;
  sandboxNetworkFirewall?: boolean;
  sandboxStateKey?: string;
  /**
   * Configured model endpoint the worker was launched against. Kept here so a
   * replacement server still knows it after a reload; a host that predates the
   * field returns no value, and usage falls back to resolving the model.
   */
  gatewayServiceId?: string;
  gatewayModelId?: string;
}

export function hostedProviderReattachSpec(
  provider: ProviderName,
  options: StartSessionOptions,
): HostedProviderReattachSpec {
  const sandboxLevel = options.sessionSandboxOptions?.level;
  return {
    routerBindingId: options.routerLaunch?.bindingId,
    permissionMode:
      options.permissionMode ??
      (provider === "codex-oss" ? "default" : undefined),
    model: options.model,
    serviceTier: options.serviceTier,
    thinking: options.thinking,
    effort: options.effort,
    clientName: options.clientName,
    executor: options.executor,
    sandboxLevel,
    sandboxNetworkFirewall:
      sandboxLevel === "project-write"
        ? options.sessionSandboxOptions?.networkFirewall !== false
        : undefined,
    sandboxStateKey: options.sessionSandboxOptions?.stateKey,
    ...(options.gatewayRoute
      ? {
          gatewayServiceId: options.gatewayRoute.serviceId,
          gatewayModelId: options.gatewayRoute.modelId,
        }
      : {}),
  };
}

export function hostedRuntimeReplacementReason(
  provider: ProviderName,
  retained: HostedProviderReattachSpec,
  requested: HostedProviderReattachSpec,
): string | undefined {
  if (
    provider === "codex-oss" &&
    retained.permissionMode !== requested.permissionMode
  ) {
    return "launch permission mode";
  }
  if (
    (retained.sandboxLevel ?? "none") !== (requested.sandboxLevel ?? "none") ||
    (requested.sandboxLevel === "project-write" &&
      retained.sandboxNetworkFirewall !== requested.sandboxNetworkFirewall)
  ) {
    return "sandbox settings";
  }
}
