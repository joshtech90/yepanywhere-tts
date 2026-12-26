import { getSessionDisplayTitle } from "@yep-anywhere/shared";
import type { SessionMetadataService } from "../metadata/index.js";
import type { ProjectDisplayNameResolver } from "../projects/paths.js";
import type { ProjectQueueService } from "../services/ProjectQueueService.js";
import type { ServerSettingsService } from "../services/ServerSettingsService.js";
import type { ExternalSessionTracker } from "../supervisor/ExternalSessionTracker.js";
import type { Supervisor } from "../supervisor/Supervisor.js";
import type { EventBus } from "../watcher/index.js";
import { LifecycleWebhookService } from "../webhooks/LifecycleWebhookService.js";
import { InactivityPushNotifier } from "./InactivityPushNotifier.js";
import { PushNotifier } from "./PushNotifier.js";
import type { PushService } from "./PushService.js";

/** The AppOptions values the session notifiers read. */
interface SessionNotifierOptions {
  eventBus?: EventBus;
  pushService?: PushService;
  projectQueueService?: ProjectQueueService;
  serverSettingsService?: ServerSettingsService;
}

interface SessionNotifierDeps {
  supervisor: Supervisor;
  externalTracker: ExternalSessionTracker | undefined;
  projectDisplayName: ProjectDisplayNameResolver;
  sessionMetadataService?: SessionMetadataService;
  getSessionSummary: (
    sessionId: string,
    projectId: string,
  ) => Promise<{ title: string | null } | null>;
}

/**
 * Starts what tells the operator about sessions from outside the app: push
 * notifications, inactivity pushes and lifecycle webhooks. The caller disposes
 * the two push notifiers.
 */
export function startSessionNotifiers(
  options: SessionNotifierOptions,
  {
    supervisor,
    externalTracker,
    projectDisplayName,
    sessionMetadataService,
    getSessionSummary,
  }: SessionNotifierDeps,
) {
  let pushNotifier: PushNotifier | undefined;
  let inactivityPushNotifier: InactivityPushNotifier | undefined;
  // Create PushNotifier if push notifications are enabled
  // This sends push notifications when sessions need user input
  if (options.eventBus && options.pushService) {
    pushNotifier = new PushNotifier({
      eventBus: options.eventBus,
      pushService: options.pushService,
      supervisor,
      projectDisplayName,
      // Name the session in the notification (custom title first).
      sessionTitle: async (projectId, sessionId) => {
        const summary = await getSessionSummary(sessionId, projectId);
        const title = getSessionDisplayTitle({
          customTitle:
            sessionMetadataService?.getMetadata(sessionId)?.customTitle,
          title: summary?.title ?? null,
        });
        return title === "Untitled" ? undefined : title;
      },
    });
  }

  if (options.eventBus && options.pushService && options.projectQueueService) {
    inactivityPushNotifier = new InactivityPushNotifier({
      eventBus: options.eventBus,
      pushService: options.pushService,
      supervisor,
      projectQueueService: options.projectQueueService,
      externalTracker,
      projectDisplayName,
    });
  }

  if (options.eventBus && options.serverSettingsService) {
    new LifecycleWebhookService({
      eventBus: options.eventBus,
      supervisor,
      serverSettingsService: options.serverSettingsService,
    });
  }
  return { pushNotifier, inactivityPushNotifier };
}
