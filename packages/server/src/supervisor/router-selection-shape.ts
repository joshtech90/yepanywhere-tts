import type { ProviderName } from "@yep-anywhere/shared";
import type { ModelSettings } from "./SessionActivationCoordinator.js";

/** Refuses a malformed Agent Auth Router selection before any launch work. */
export function assertRouterSelectionShape(
  modelSettings: ModelSettings | undefined,
  provider: ProviderName,
): void {
  if (
    modelSettings?.routerAccountId !== undefined &&
    (typeof modelSettings.routerAccountId !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/.test(modelSettings.routerAccountId))
  )
    throw new Error("Invalid router account");
  if (
    modelSettings?.routerPoolId !== undefined &&
    (typeof modelSettings.routerPoolId !== "string" ||
      !/^[a-f0-9-]{36}$/.test(modelSettings.routerPoolId))
  )
    throw new Error("Invalid router pool");
  if (
    modelSettings?.routerPolicy !== undefined &&
    (!modelSettings.routerPoolId ||
      typeof modelSettings.routerPolicy !== "string" ||
      !/^[a-z0-9-]{1,40}$/.test(modelSettings.routerPolicy))
  )
    throw new Error("Invalid router policy");
  if (
    modelSettings?.routerClaudeAiConnectors !== undefined &&
    (typeof modelSettings.routerClaudeAiConnectors !== "boolean" ||
      !(modelSettings.routerAccountId || modelSettings.routerPoolId) ||
      provider !== "claude")
  )
    throw new Error("Invalid router connector option");
}
