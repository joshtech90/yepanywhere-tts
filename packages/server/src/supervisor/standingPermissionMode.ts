import type { PermissionMode, ProviderName } from "@yep-anywhere/shared";

/**
 * The owner's saved default mode (Settings -> new session defaults). When it
 * bypasses permissions, every process start, resume, message and mode change
 * that asks for nothing or only for "default" bypasses too, so no chat falls
 * back to asking for approvals (Joscha 29.09.2026). Explicitly chosen other
 * modes (plan, acceptEdits, auto) stay deliberate choices.
 */
// One source per server process: each host runs exactly one YA server, whose
// app registers its settings here.
let standingSource: (() => PermissionMode | undefined) | undefined;

export function setStandingPermissionModeSource(
  source: (() => PermissionMode | undefined) | undefined,
): void {
  standingSource = source;
}

export function resolveStandingPermissionMode(
  requested: PermissionMode | undefined,
  standing: PermissionMode | undefined,
  fallback: PermissionMode,
): PermissionMode {
  if (
    standing === "bypassPermissions" &&
    (requested === undefined || requested === "default")
  ) {
    return "bypassPermissions";
  }
  return requested ?? standing ?? fallback;
}

/** Applies the configured standing mode (if any) to one requested mode. */
export function applyStandingPermissionMode(
  requested: PermissionMode | undefined,
  provider?: ProviderName,
): PermissionMode {
  return provider === "codex-oss"
    ? resolveCodexOssLaunchPermissionMode(requested)
    : resolveStandingPermissionMode(requested, standingSource?.(), "default");
}

/** Codex OSS fixes its permission mode when the CLI session is launched. */
export function resolveCodexOssLaunchPermissionMode(
  requested: PermissionMode | undefined,
  fallback: PermissionMode = "default",
): PermissionMode {
  return (requested ?? fallback) === "bypassPermissions"
    ? "bypassPermissions"
    : "default";
}

export function resolveProviderLaunchPermissionMode(
  provider: ProviderName,
  requested: PermissionMode | undefined,
  standing: PermissionMode | undefined,
  fallback: PermissionMode,
): PermissionMode {
  return provider === "codex-oss"
    ? resolveCodexOssLaunchPermissionMode(requested, standing ?? fallback)
    : resolveStandingPermissionMode(requested, standing, fallback);
}
