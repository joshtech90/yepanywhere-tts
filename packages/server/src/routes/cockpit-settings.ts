import {
  DEFAULT_AUTO_SESSION_TITLE_SETTINGS,
  type NewSessionDefaults,
  normalizeAutoSessionTitleSettings,
  normalizeCockpitProjectFavorites,
} from "@yep-anywhere/shared";
import type { Principal } from "../auth/principal.js";
import type { ServerSettings } from "../services/server-settings.js";
import type { ServerSettingsService } from "../services/ServerSettingsService.js";

/**
 * Reads the settings only this fork has. Returns the refusal, if any; the
 * accepted fields land in `updates`.
 */
export function readCockpitSettings(
  body: Partial<ServerSettings>,
  updates: Partial<ServerSettings>,
  saved: Pick<ServerSettingsService, "getSetting">,
): string | undefined {
  if ("autoSessionTitle" in body) {
    const raw: unknown = body.autoSessionTitle;
    if (raw === undefined || raw === null) {
      updates.autoSessionTitle = DEFAULT_AUTO_SESSION_TITLE_SETTINGS;
    } else if (typeof raw !== "object" || Array.isArray(raw)) {
      return "autoSessionTitle must be an object";
    } else {
      // Merge onto the stored value so a partial patch (just `enabled`, say)
      // keeps the other fields instead of resetting them to defaults.
      updates.autoSessionTitle = normalizeAutoSessionTitleSettings(
        raw,
        normalizeAutoSessionTitleSettings(saved.getSetting("autoSessionTitle")),
      );
    }
  }
  if ("cockpitProjectFavorites" in body) {
    const favorites = normalizeCockpitProjectFavorites(
      body.cockpitProjectFavorites ?? [],
    );
    if (!favorites) return "cockpitProjectFavorites must be an array";
    updates.cockpitProjectFavorites = favorites;
  }
  return undefined;
}

/**
 * New-session defaults as a limited user reads them: without the owner's
 * account route, and fixed on Claude Opus for the users the host names in
 * YEP_CLAUDE_DEFAULT_USERS (unless their provider or model is locked anyway).
 */
export function limitedUserNewSessionDefaults(
  saved: NewSessionDefaults | undefined,
  principal: Principal,
): NewSessionDefaults | undefined {
  const { lastCodexModelProvider: _, ...defaults } = saved ?? {};
  if (
    principal.kind === "limited" &&
    !principal.grants.lock.provider &&
    !principal.grants.lock.model &&
    process.env.YEP_CLAUDE_DEFAULT_USERS?.split(",").some(
      (name) => name.trim() === principal.username,
    )
  ) {
    return {
      ...defaults,
      selectionMode: "fixed",
      provider: "claude",
      model: "opus",
      providers: {
        ...defaults.providers,
        claude: { ...defaults.providers?.claude, model: "opus" },
      },
    };
  }
  return saved ? defaults : undefined;
}
