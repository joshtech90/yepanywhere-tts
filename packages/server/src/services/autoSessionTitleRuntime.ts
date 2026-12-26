import {
  DEFAULT_PROVIDER,
  normalizeAutoSessionTitleSettings,
  type ProviderName,
  type UrlProjectId,
} from "@yep-anywhere/shared";
import type { SessionMetadataService } from "../metadata/index.js";
import type { Supervisor } from "../supervisor/Supervisor.js";
import type { EventBus } from "../watcher/EventBus.js";
import { AutoSessionTitleService } from "./AutoSessionTitleService.js";
import type { GlobalSessionItem } from "./global-session-types.js";
import type { ServerSettingsService } from "./ServerSettingsService.js";

export interface AutoSessionTitleRuntimeDeps {
  eventBus?: EventBus;
  sessionMetadataService?: SessionMetadataService;
  serverSettingsService?: ServerSettingsService;
  supervisor: Supervisor;
  /** Every saved session, for the one-time pass over old ones. */
  listSessions: () => Promise<readonly GlobalSessionItem[]>;
  getSessionSummary: (
    sessionId: string,
    projectId: string,
  ) => Promise<{
    provider?: ProviderName;
    fullTitle?: string | null;
    title?: string | null;
    lastAgentText?: string;
    messageCount: number;
  } | null>;
}

export function createAutoSessionTitleRuntime(
  deps: AutoSessionTitleRuntimeDeps,
): AutoSessionTitleService | undefined {
  if (!deps.eventBus || !deps.sessionMetadataService) {
    return undefined;
  }
  const metadataService = deps.sessionMetadataService;
  const autoSessionTitleService = new AutoSessionTitleService({
    eventBus: deps.eventBus,
    getSettings: () =>
      normalizeAutoSessionTitleSettings(
        deps.serverSettingsService?.getSetting("autoSessionTitle"),
      ),
    getCustomTitle: (sessionId) =>
      metadataService.getMetadata?.(sessionId)?.customTitle,
    setTitle: async (sessionId, title) => {
      await metadataService.setTitle(sessionId, title);
    },
    loadContext: async (sessionId, projectId) => {
      const summary = await deps.getSessionSummary(sessionId, projectId);
      if (!summary) return null;
      return {
        provider: summary.provider ?? DEFAULT_PROVIDER,
        fullTitle: summary.fullTitle ?? summary.title ?? null,
        lastAgentText: summary.lastAgentText,
        messageCount: summary.messageCount,
      };
    },
    generateTitle: async (provider, request) =>
      deps.supervisor.generateSummary(provider, {
        purpose: "session-retitle",
        strategy: "side-session",
        transcriptExcerpt: request.transcriptExcerpt,
        currentTitle: request.currentTitle,
        lengthTarget: request.lengthTarget,
        language: request.language,
        model: request.model,
        signal: request.signal,
      }),
  });
  autoSessionTitleService.start();
  const titleSettings = normalizeAutoSessionTitleSettings(
    deps.serverSettingsService?.getSetting("autoSessionTitle"),
  );
  if (titleSettings.enabled && titleSettings.backfillExisting) {
    // The saved catalog does not re-announce old sessions, so hand the known
    // ones over once; the service still titles them one at a time.
    void deps
      .listSessions()
      .then((sessions) =>
        autoSessionTitleService.backfill(
          sessions.map((session) => ({
            sessionId: session.id,
            projectId: session.projectId as UrlProjectId,
            activityAt: session.updatedAt,
          })),
        ),
      )
      .catch((error: unknown) => {
        console.warn(
          "[AutoSessionTitle] Backfill could not list sessions:",
          error,
        );
      });
  }
  return autoSessionTitleService;
}
