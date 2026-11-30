import {
  DEFAULT_PROVIDER,
  normalizeAutoSessionTitleSettings,
  type ProviderName,
} from "@yep-anywhere/shared";
import type { SessionIndexService } from "../indexes/index.js";
import type { SessionMetadataService } from "../metadata/index.js";
import type { CodexSessionScanner } from "../projects/codex-scanner.js";
import type { GeminiSessionScanner } from "../projects/gemini-scanner.js";
import type { ProjectScanner } from "../projects/scanner.js";
import { buildProviderProjectCatalog } from "../routes/provider-catalog.js";
import type { GrokSessionReader } from "../sessions/grok-reader.js";
import type { PiSessionReader } from "../sessions/pi-reader.js";
import type { GeminiSessionReader } from "../sessions/gemini-reader.js";
import { listSessionsAcrossProviders } from "../sessions/provider-resolution.js";
import type {
  ISessionReader,
  SessionReaderFactory,
} from "../sessions/types.js";
import type { Supervisor } from "../supervisor/Supervisor.js";
import type { EventBus } from "../watcher/EventBus.js";
import { AutoSessionTitleService } from "./AutoSessionTitleService.js";
import type { ServerSettingsService } from "./ServerSettingsService.js";

export interface AutoSessionTitleRuntimeDeps {
  eventBus?: EventBus;
  sessionMetadataService?: SessionMetadataService;
  serverSettingsService?: ServerSettingsService;
  sessionIndexService?: SessionIndexService;
  supervisor: Supervisor;
  scanner: ProjectScanner;
  codexScanner: CodexSessionScanner;
  geminiScanner: GeminiSessionScanner;
  readerFactory: SessionReaderFactory;
  codexSessionsDir: string;
  codexReaderFactory: (projectPath: string) => ISessionReader;
  geminiSessionsDir: string;
  geminiReaderFactory: (projectPath: string) => GeminiSessionReader;
  grokSessionsDir: string;
  grokReaderFactory: (projectPath: string) => GrokSessionReader;
  piSessionsDir: string;
  piReaderFactory: (projectPath: string) => PiSessionReader;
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
    const titles = autoSessionTitleService;
    // The persisted index does not re-announce old sessions, so hand the
    // known ones over once; the service still titles them one at a time.
    void (async () => {
      const projects = await deps.scanner.listProjects();
      const catalog = await buildProviderProjectCatalog({
        projects,
        codexScanner: deps.codexScanner,
        geminiScanner: deps.geminiScanner,
      });
      for (const project of projects) {
        // One unreadable project must not cost every later project its turn.
        try {
          const sessions = await listSessionsAcrossProviders(
            project,
            {
              // Public YA ids, which getSessionSummary resolves later.
              identities: metadataService.identities,
              readerFactory: deps.readerFactory,
              sessionIndexService: deps.sessionIndexService,
              codexSessionsDir: deps.codexSessionsDir,
              codexReaderFactory: deps.codexReaderFactory,
              geminiSessionsDir: deps.geminiSessionsDir,
              geminiReaderFactory: deps.geminiReaderFactory,
              geminiHashToCwd: catalog.geminiHashToCwd,
              grokSessionsDir: deps.grokSessionsDir,
              grokReaderFactory: deps.grokReaderFactory,
              piSessionsDir: deps.piSessionsDir,
              piReaderFactory: deps.piReaderFactory,
            },
            catalog,
          );
          titles.backfill(
            sessions.map((session) => ({
              sessionId: session.id,
              projectId: project.id,
              activityAt: session.updatedAt,
            })),
          );
        } catch (error) {
          console.warn(
            `[AutoSessionTitle] Backfill skipped project ${project.id}:`,
            error,
          );
        }
      }
    })().catch((error: unknown) => {
      console.warn(
        "[AutoSessionTitle] Backfill could not list sessions:",
        error,
      );
    });
  }
  return autoSessionTitleService;
}
