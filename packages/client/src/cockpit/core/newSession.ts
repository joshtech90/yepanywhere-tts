import type {
  CreateProjectQueueItemRequest,
  EffortLevel,
  ModelInfo,
  NewSessionDefaults,
  PermissionMode,
  ProviderInfo,
  ProviderName,
  ThinkingMode,
} from "@yep-anywhere/shared";
import type { SessionOptions } from "../../api/sessionApiTypes";
import {
  getEffortLevelOptions,
  getThinkingModeOptions,
  resolveSupportedEffortLevel,
  resolveSupportedThinkingMode,
  type EffortLevelOption,
  type EffortLevelTranslate,
} from "../../lib/effortLevels";
import {
  getPreferredProviderModelId,
  getProviderSessionDefaults,
  withProviderSessionDefaults,
} from "../../lib/newSessionDefaults";
import { toThinkingOption } from "../../lib/newSessionOptions";
import { getPermissionModeOptions } from "../../lib/permissionModes";

/** What the Cockpit asks for when it launches a session. */
export interface CockpitLaunchSelection {
  provider: ProviderName | null;
  model: string | null;
  thinkingMode: ThinkingMode;
  effortLevel: EffortLevel;
  permissionMode: PermissionMode;
  /** Codex account route; absent starts on the configured default. */
  modelProvider?: string;
}

/** Launch options plus the Codex account route, sent only when chosen. */
export type CockpitSessionOptions = SessionOptions & { modelProvider?: string };

/** Choices the current provider and model actually offer. */
export interface CockpitLaunchChoices {
  models: ModelInfo[];
  modelInfo: ModelInfo | null;
  effortOptions: EffortLevelOption[];
  thinkingModes: ThinkingMode[];
  permissionModes: PermissionMode[];
  supportsPermissionMode: boolean;
  supportsThinking: boolean;
  /** Account routes to choose from; empty when there is no choice. */
  accounts: NonNullable<ProviderInfo["launchAccounts"]>;
  /** The selection with every value snapped to what is offered. */
  effective: CockpitLaunchSelection;
}

export interface CockpitLegacyThinking {
  thinkingMode: ThinkingMode;
  effortLevel: EffortLevel;
}

/** Providers YA can start: installed, auth is checked by the launch itself. */
export function launchableProviders(providers: ProviderInfo[]): ProviderInfo[] {
  return providers.filter((provider) => provider.installed && provider.enabled);
}

/**
 * Selection for one provider from the saved new-session defaults, which the
 * classic form keeps too, so both surfaces start from the same last choice.
 */
export function selectionForProvider(
  defaults: NewSessionDefaults | null | undefined,
  provider: ProviderInfo,
  legacy: CockpitLegacyThinking,
  permissionMode: PermissionMode,
): CockpitLaunchSelection {
  const scoped = getProviderSessionDefaults(defaults, provider.name, legacy);
  return {
    provider: provider.name,
    modelProvider:
      provider.name === "codex" && defaults?.selectionMode !== "fixed"
        ? defaults?.lastCodexModelProvider
        : undefined,
    model: getPreferredProviderModelId(
      provider.name,
      provider.models ?? [],
      scoped.model,
    ),
    thinkingMode: scoped.thinkingMode ?? legacy.thinkingMode,
    effortLevel: scoped.effortLevel ?? legacy.effortLevel,
    permissionMode,
  };
}

export function initialLaunchSelection(
  defaults: NewSessionDefaults | null | undefined,
  providers: ProviderInfo[],
  legacy: CockpitLegacyThinking,
): CockpitLaunchSelection | null {
  const launchable = launchableProviders(providers);
  const provider =
    launchable.find((entry) => entry.name === defaults?.provider) ??
    launchable.find((entry) => entry.name === "claude") ??
    launchable[0];
  if (!provider) return null;
  return selectionForProvider(
    defaults,
    provider,
    legacy,
    defaults?.permissionMode ?? "default",
  );
}

export function launchChoices(
  selection: CockpitLaunchSelection,
  provider: ProviderInfo | undefined,
  translate?: EffortLevelTranslate,
): CockpitLaunchChoices {
  const models = provider?.models ?? [];
  const modelInfo =
    models.find((model) => model.id === selection.model) ?? null;
  const effortOptions = getEffortLevelOptions({
    provider: provider ?? selection.provider,
    model: modelInfo,
    translate,
  });
  const thinkingModes = getThinkingModeOptions({
    provider: provider ?? selection.provider,
    model: modelInfo,
    effortOptions,
  });
  const permissionModes = getPermissionModeOptions({ model: modelInfo });
  const supportsPermissionMode = provider?.supportsPermissionMode !== false;
  const supportsThinking =
    provider?.supportsThinkingToggle !== false &&
    thinkingModes.some((mode) => mode !== "off");
  const accounts = provider?.launchAccounts ?? [];
  const chosenAccount = accounts.find(
    (account) => account.id === selection.modelProvider && !account.isDefault,
  );
  return {
    models,
    modelInfo,
    effortOptions,
    thinkingModes,
    permissionModes,
    supportsPermissionMode,
    supportsThinking,
    accounts,
    effective: {
      ...selection,
      modelProvider: chosenAccount?.id,
      thinkingMode: resolveSupportedThinkingMode(
        selection.thinkingMode,
        thinkingModes,
      ),
      effortLevel: resolveSupportedEffortLevel(
        selection.effortLevel,
        effortOptions,
      ),
      permissionMode: permissionModes.includes(selection.permissionMode)
        ? selection.permissionMode
        : "default",
    },
  };
}

export function launchOptions(
  choices: CockpitLaunchChoices,
): CockpitSessionOptions {
  const { effective } = choices;
  return {
    ...(effective.modelProvider
      ? { modelProvider: effective.modelProvider }
      : {}),
    provider: effective.provider ?? undefined,
    model: effective.model ?? undefined,
    thinking: choices.supportsThinking
      ? toThinkingOption(effective.thinkingMode, effective.effortLevel)
      : "off",
    ...(choices.supportsPermissionMode
      ? { mode: effective.permissionMode }
      : {}),
  };
}

/** Saved defaults after a successful launch: the next form starts from here. */
export function rememberLaunch(
  defaults: NewSessionDefaults | null | undefined,
  selection: CockpitLaunchSelection,
  legacy: CockpitLegacyThinking,
): NewSessionDefaults | null {
  if (!selection.provider || defaults?.selectionMode === "fixed") return null;
  const remembered = withProviderSessionDefaults(
    {
      ...defaults,
      provider: selection.provider,
      permissionMode: selection.permissionMode,
    },
    selection.provider,
    {
      model: selection.model ?? undefined,
      thinkingMode: selection.thinkingMode,
      effortLevel: selection.effortLevel,
    },
    legacy,
  );
  if (selection.provider === "codex") {
    if (selection.modelProvider)
      remembered.lastCodexModelProvider = selection.modelProvider;
    else delete remembered.lastCodexModelProvider;
  }
  return remembered;
}

/** A typed folder: `~` stays for the server to expand, trailing slashes go. */
export function normalizeProjectPath(input: string): string {
  const trimmed = input.trim();
  return trimmed.length > 1 ? trimmed.replace(/\/+$/, "") : trimmed;
}

/**
 * A new session that starts only once its project is quiet: the server's
 * Project Queue holds it and launches it after every session in the project
 * finished (topics/project-queue.md). Same launch choices as "start now".
 */
export function cockpitQueuedSessionRequest(
  text: string,
  options: CockpitSessionOptions,
  now: number = Date.now(),
): CreateProjectQueueItemRequest {
  const mode = options.mode ? { mode: options.mode } : {};
  return {
    target: {
      type: "new-session",
      ...(options.provider ? { provider: options.provider } : {}),
      ...(options.model ? { model: options.model } : {}),
      ...(options.thinking ? { thinking: options.thinking } : {}),
      ...(options.modelProvider
        ? { modelProvider: options.modelProvider }
        : {}),
      ...mode,
      title: text,
    },
    message: {
      text,
      ...mode,
      metadata: { deliveryIntent: "deferred", clientTimestamp: now },
    },
    createdFrom: { client: "new-session" },
  };
}
