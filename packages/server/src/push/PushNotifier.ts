/**
 * PushNotifier - Sends push notifications for session attention events
 *
 * Listens to EventBus for process state changes and sends push notifications
 * when a session enters waiting-input state (tool approval or user question)
 * or stops after active work. The service worker on the client handles
 * suppressing notifications when the app is already focused.
 */

import { basename } from "node:path";
import type { UrlProjectId } from "@yep-anywhere/shared";
import {
  decodeProjectId,
  getProjectName,
  type ProjectDisplayNameResolver,
} from "../projects/paths.js";
import type { Process } from "../supervisor/Process.js";
import type { Supervisor } from "../supervisor/Supervisor.js";
import type { InputRequest } from "../supervisor/types.js";
import type {
  BusEvent,
  EventBus,
  ProcessStateEvent,
  ProcessTerminatedEvent,
  SessionUpdatedEvent,
} from "../watcher/EventBus.js";
import { TextAskPushes } from "./text-ask-pushes.js";
import type { PushService } from "./PushService.js";
import type {
  DismissPayload,
  PendingInputPayload,
  SessionHaltedPayload,
} from "./types.js";

export interface PushNotifierOptions {
  eventBus: EventBus;
  pushService: PushService;
  supervisor: Supervisor;
  /** Names the project in a notification; defaults to the path's name. */
  projectDisplayName?: ProjectDisplayNameResolver;
  /** Resolves the session's display title; notifications omit it otherwise. */
  sessionTitle?: (
    projectId: UrlProjectId,
    sessionId: string,
  ) => Promise<string | undefined>;
}

/**
 * Bounds for the final-answer excerpt and the session title. An encrypted,
 * base64url-encoded Web Push payload relayed as an FCM data message must stay
 * below 4 KiB, so every user-authored field is bounded.
 */
const LAST_MESSAGE_MAX_CHARS = 400;
const LAST_MESSAGE_MAX_BYTES = 1000;
const TITLE_MAX_CHARS = 120;
const TITLE_MAX_BYTES = 360;

/** Whitespace-collapsed text cut to both bounds, with an ellipsis if cut. */
function boundText(
  raw: string,
  maxChars: number,
  maxBytes: number,
): string | undefined {
  const text = raw.replace(/\s+/g, " ").trim();
  if (!text) return undefined;
  let cut = Array.from(text).slice(0, maxChars).join("");
  while (Buffer.byteLength(cut) > maxBytes) {
    cut = Array.from(cut).slice(0, -20).join("");
  }
  return cut.length < text.length ? `${cut.trimEnd()}…` : cut;
}

type HistoryEntry = {
  type?: string;
  message?: { role?: string; content?: unknown };
};

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((block: unknown) => {
      if (!block || typeof block !== "object") return "";
      const { type, text } = block as { type?: unknown; text?: unknown };
      return type === "text" && typeof text === "string" ? text : "";
    })
    .join("\n");
}

/**
 * The text of the newest assistant message that has any, whitespace-collapsed
 * and cut to the notification bounds. Undefined when there is none.
 */
export function finalAnswerExcerpt(
  history: readonly HistoryEntry[],
): string | undefined {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const entry = history[index];
    const role = entry?.type ?? entry?.message?.role;
    // A user prompt ends the finished turn; its text is never quoted as the
    // answer. Tool results arrive as user rows without text blocks.
    if (role === "user" && textOf(entry?.message?.content).trim()) {
      return undefined;
    }
    if (role !== "assistant") continue;
    const excerpt = boundText(
      textOf(entry?.message?.content),
      LAST_MESSAGE_MAX_CHARS,
      LAST_MESSAGE_MAX_BYTES,
    );
    if (excerpt) return excerpt;
  }
  return undefined;
}

interface PendingNotification {
  process: Process;
  requestId: string;
  delivered: boolean;
  dismissedAt?: string;
}

interface NotificationState {
  active: boolean;
  stoppedAtUserTurn?: number;
  errorNotified: boolean;
}

const shorten = (text: string) =>
  text.length > 60 ? `${text.slice(0, 57)}...` : text;

export class PushNotifier {
  private eventBus: EventBus;
  private pushService: PushService;
  private supervisor: Supervisor;
  private readonly projectDisplayName: ProjectDisplayNameResolver;
  private readonly resolveSessionTitle: PushNotifierOptions["sessionTitle"];
  private unsubscribe: (() => void) | null = null;
  /**
   * Track sessions we've sent notifications for (to know when to send
   * dismiss). Each entry is deleted when its dismiss is sent.
   */
  private sessionsWithNotification = new Map<string, PendingNotification>();
  // Key by process lifetime: replacement sessions cannot inherit suppression,
  // and terminated processes do not leave an unbounded session-id ledger.
  private processStates = new WeakMap<Process, NotificationState>();
  private disposed = false;
  private readonly textAsks = new TextAskPushes({
    allowed: (sessionId) => this.mayAsk(sessionId),
    send: (event, title, key) => this.sendTextAsk(event, title, key),
    dismiss: (sessionId) => this.sendDismiss(sessionId),
  });

  constructor(options: PushNotifierOptions) {
    this.eventBus = options.eventBus;
    this.pushService = options.pushService;
    this.supervisor = options.supervisor;
    this.projectDisplayName = options.projectDisplayName ?? getProjectName;
    this.resolveSessionTitle = options.sessionTitle;

    // Subscribe to EventBus for process state changes
    this.unsubscribe = this.eventBus.subscribe((event: BusEvent) => {
      if (this.disposed) return;
      if (event.type === "process-state-changed") {
        void this.handleProcessStateChange(event);
      } else if (event.type === "process-terminated") {
        void this.handleProcessTerminated(event);
      } else if (
        event.type === "session-aborted" ||
        event.type === "session-stop-requested"
      ) {
        this.suppressSession(event.sessionId);
      } else if (event.type === "session-updated") {
        void this.textAsks.observe(event);
      }
    });
  }

  /**
   * Handle process state change events.
   * Sends push notification when entering waiting-input state.
   * Sends dismiss when leaving waiting-input state (if we sent a notification).
   */
  private async handleProcessStateChange(
    event: ProcessStateEvent,
  ): Promise<void> {
    const process = this.supervisor.getProcessForSession(event.sessionId);
    const state = process ? this.getNotificationState(process) : undefined;
    // Consume the edge before any asynchronous dismiss/send. Iterator closure
    // can publish another idle event while the first delivery is still pending.
    const completed = state?.active === true && event.activity === "idle";
    const started = state?.active === false && event.activity !== "idle";
    if (state) {
      state.active = event.activity !== "idle";
    }
    if (started || event.activity === "in-turn") {
      void this.textAsks.turnStarted(event.sessionId);
    }

    // Send dismiss when leaving waiting-input (if we sent a notification for it)
    if (event.activity !== "waiting-input") {
      const pending = this.sessionsWithNotification.get(event.sessionId);
      if (pending) {
        this.sessionsWithNotification.delete(event.sessionId);
        pending.dismissedAt = event.timestamp;
        if (pending.delivered)
          await this.sendDismiss(event.sessionId, event.timestamp);
      }
      if (event.activity !== "idle") {
        return;
      }

      if (!completed) {
        return;
      }

      await this.handleSessionIdle(event);
      return;
    }

    // Check if there are any subscriptions
    if (this.pushService.getSubscriptionCount() === 0) {
      return;
    }

    // Get the process to access the InputRequest details
    if (process?.state.type !== "waiting-input") {
      return;
    }
    if (state?.stoppedAtUserTurn !== undefined || this.disposed) return;

    const request = process.state.request;
    const inputType =
      request.type === "tool-approval" ? "tool-approval" : "user-question";

    // Check if this notification type is enabled in settings
    const settingKey =
      inputType === "tool-approval" ? "toolApproval" : "userQuestion";
    if (!this.pushService.isNotificationTypeEnabled(settingKey)) {
      return;
    }

    const previous = this.sessionsWithNotification.get(event.sessionId);
    if (previous?.process === process && previous.requestId === request.id)
      return;
    const pending: PendingNotification = {
      process,
      requestId: request.id,
      delivered: false,
    };
    // Claim this request before title lookup or delivery yields.
    this.sessionsWithNotification.set(event.sessionId, pending);
    const projectName = this.getProjectName(event.projectId);
    const summary = this.buildSummary(request);
    // Without a resolver stay synchronous, as delivery was before titles.
    const sessionTitle =
      this.resolveSessionTitle &&
      (await this.getSessionTitle(event.projectId, event.sessionId));
    // The lookup yielded: an answer in the meantime already sent no dismiss
    // for a notification that does not exist yet, so do not send a stale one.
    const currentProcess = this.supervisor.getProcessForSession(
      event.sessionId,
    );
    const current = currentProcess?.state;
    if (
      this.disposed ||
      pending.dismissedAt ||
      currentProcess !== process ||
      this.getNotificationState(process).stoppedAtUserTurn !== undefined ||
      current?.type !== "waiting-input" ||
      current.request.id !== request.id
    ) {
      if (this.sessionsWithNotification.get(event.sessionId) === pending) {
        this.sessionsWithNotification.delete(event.sessionId);
      }
      return;
    }

    const payload: PendingInputPayload = {
      type: "pending-input",
      sessionId: event.sessionId,
      projectId: event.projectId,
      projectName,
      inputType,
      summary,
      requestId: request.id,
      timestamp: event.timestamp,
      ...(sessionTitle ? { sessionTitle } : {}),
    };

    await this.sendPendingInput(payload, () => {
      pending.delivered = true;
    });
    // An answer can arrive before the transport acknowledges the push.
    // Use the answer's event time, never the later delivery time.
    if (pending.delivered && pending.dismissedAt)
      await this.sendDismiss(event.sessionId, pending.dismissedAt);
    if (
      (!pending.delivered || pending.dismissedAt) &&
      this.sessionsWithNotification.get(event.sessionId) === pending
    ) {
      this.sessionsWithNotification.delete(event.sessionId);
    }
  }

  /**
   * Whether a device got it while this notifier still runs; `onSent` runs
   * before any event that follows the delivery.
   */
  private async sendPendingInput(
    payload: PendingInputPayload,
    onSent?: () => void,
  ): Promise<boolean> {
    try {
      const results = await this.pushService.sendToAll(payload);
      const successCount = results.filter((r) => r.success).length;
      if (successCount === 0 || this.disposed) return false;
      console.log(
        `[PushNotifier] Sent pending-input notification to ${successCount}/${results.length} devices`,
      );
      onSent?.();
      return true;
    } catch (error) {
      console.error("[PushNotifier] Failed to send push notification:", error);
      return false;
    }
  }

  private mayAsk(sessionId: string): boolean {
    const process = this.supervisor.getProcessForSession(sessionId);
    return (
      this.pushService.getSubscriptionCount() > 0 &&
      this.pushService.isNotificationTypeEnabled("userQuestion") &&
      // The harness's own request already notifies under the same tag.
      process?.state.type !== "waiting-input" &&
      (!process ||
        this.getNotificationState(process).stoppedAtUserTurn === undefined)
    );
  }

  private async sendTextAsk(
    event: SessionUpdatedEvent,
    title: string,
    key: string,
  ): Promise<boolean> {
    const sessionTitle =
      this.resolveSessionTitle &&
      (await this.getSessionTitle(event.projectId, event.sessionId));
    return this.sendPendingInput({
      type: "pending-input",
      sessionId: event.sessionId,
      projectId: event.projectId,
      projectName: this.getProjectName(event.projectId),
      inputType: "user-question",
      summary: shorten(title),
      requestId: key,
      timestamp: event.timestamp,
      ...(sessionTitle ? { sessionTitle } : {}),
    });
  }

  /**
   * Notify when a live process finishes active work and reaches idle.
   *
   * Supervisor also emits a synthetic idle event while unregistering a process.
   * Ignore that cleanup event by requiring the process to still be present and
   * actually idle, matching the lifecycle webhook semantics.
   */
  private async handleSessionIdle(event: ProcessStateEvent): Promise<void> {
    const process = this.supervisor.getProcessForSession(event.sessionId);
    if (
      this.disposed ||
      process?.state.type !== "idle" ||
      this.getNotificationState(process).stoppedAtUserTurn !== undefined
    ) {
      return;
    }

    await this.sendSessionHalted(
      {
        sessionId: event.sessionId,
        projectId: event.projectId,
        reason: "completed",
        duration: this.getDurationMs(process.startedAt, event.timestamp),
        timestamp: event.timestamp,
        lastMessage: this.getFinalAnswerExcerpt(process),
      },
      process,
    );
  }

  /**
   * Notify when a process terminates unexpectedly.
   */
  private async handleProcessTerminated(
    event: ProcessTerminatedEvent,
  ): Promise<void> {
    const process = this.supervisor.getProcessForSession(event.sessionId);
    if (this.disposed) return;
    if (process) {
      const state = this.getNotificationState(process);
      if (state.stoppedAtUserTurn !== undefined || state.errorNotified) return;
      state.active = false;
      state.errorNotified = true;
    }
    await this.sendSessionHalted(
      {
        sessionId: event.sessionId,
        projectId: event.projectId,
        reason: "error",
        duration: this.getDurationMs(process?.startedAt, event.timestamp),
        timestamp: event.timestamp,
      },
      process,
    );
  }

  /**
   * An intentional Stop/Kill was requested, before it can emit provider
   * cleanup events. Reached only from the bus, so nothing can suppress a
   * session without announcing the stop to the rest of the server.
   */
  private suppressSession(sessionId: string): void {
    const process = this.supervisor.getProcessForSession(sessionId);
    if (process) {
      this.getNotificationState(process).stoppedAtUserTurn =
        process.userTurnVersion;
    }
  }

  private getNotificationState(process: Process): NotificationState {
    let state = this.processStates.get(process);
    if (!state) {
      state = { active: false, errorNotified: false };
      this.processStates.set(process, state);
    }
    // Cleanup may repeat idle/in-turn/waiting-input. Only accepted fresh user
    // work (or a new Process) ends intentional-stop suppression.
    if (
      state.stoppedAtUserTurn !== undefined &&
      state.stoppedAtUserTurn !== process.userTurnVersion
    ) {
      state.stoppedAtUserTurn = undefined;
      state.errorNotified = false;
    }
    return state;
  }

  private async sendSessionHalted(
    input: {
      sessionId: string;
      projectId: UrlProjectId;
      reason: SessionHaltedPayload["reason"];
      duration: number;
      timestamp: string;
      lastMessage?: string;
    },
    process?: Process,
  ): Promise<void> {
    const userTurnVersion = process?.userTurnVersion;
    if (this.pushService.getSubscriptionCount() === 0) {
      return;
    }

    if (!this.pushService.isNotificationTypeEnabled("sessionHalted")) {
      return;
    }

    // Without a resolver stay synchronous, as delivery was before titles.
    const sessionTitle =
      this.resolveSessionTitle &&
      (await this.getSessionTitle(input.projectId, input.sessionId));
    // Title resolution may outlive Stop, shutdown, or the next turn. Keep
    // the originating Process even if normal cleanup unregisters it.
    const current = this.supervisor.getProcessForSession(input.sessionId);
    if (
      this.disposed ||
      (process &&
        (process.userTurnVersion !== userTurnVersion ||
          this.getNotificationState(process).stoppedAtUserTurn !== undefined ||
          (current && current !== process)))
    ) {
      return;
    }
    const payload: SessionHaltedPayload = {
      type: "session-halted",
      sessionId: input.sessionId,
      projectId: input.projectId,
      projectName: this.getProjectName(input.projectId),
      reason: input.reason,
      duration: input.duration,
      timestamp: input.timestamp,
      ...(sessionTitle ? { sessionTitle } : {}),
      ...(input.lastMessage ? { lastMessage: input.lastMessage } : {}),
    };

    try {
      const results = await this.pushService.sendToAll(payload);
      const successCount = results.filter((r) => r.success).length;
      if (successCount > 0) {
        console.log(
          `[PushNotifier] Sent session-halted notification to ${successCount}/${results.length} devices`,
        );
      }
    } catch (error) {
      console.error(
        "[PushNotifier] Failed to send session-halted notification:",
        error,
      );
    }
  }

  /**
   * Send a dismiss notification to close notifications on all devices.
   */
  private async sendDismiss(
    sessionId: string,
    timestamp = new Date().toISOString(),
  ): Promise<void> {
    if (this.pushService.getSubscriptionCount() === 0) {
      return;
    }

    const payload: DismissPayload = {
      type: "dismiss",
      sessionId,
      timestamp,
    };

    try {
      await this.pushService.sendToAll(payload);
      console.log(`[PushNotifier] Sent dismiss for session ${sessionId}`);
    } catch (error) {
      console.error("[PushNotifier] Failed to send dismiss:", error);
    }
  }

  /** A title lookup must never cost the notification itself. */
  private async getSessionTitle(
    projectId: UrlProjectId,
    sessionId: string,
  ): Promise<string | undefined> {
    if (!this.resolveSessionTitle) return undefined;
    try {
      const title = await this.resolveSessionTitle(projectId, sessionId);
      return title
        ? boundText(title, TITLE_MAX_CHARS, TITLE_MAX_BYTES)
        : undefined;
    } catch {
      return undefined;
    }
  }

  private getFinalAnswerExcerpt(process: Process): string | undefined {
    try {
      return finalAnswerExcerpt(process.getMessageHistory());
    } catch {
      return undefined;
    }
  }

  /**
   * Get project name from projectId.
   */
  private getProjectName(projectId: UrlProjectId): string {
    try {
      return this.projectDisplayName(decodeProjectId(projectId));
    } catch {
      return "Unknown Project";
    }
  }

  /**
   * Build a human-readable summary from the InputRequest.
   */
  private buildSummary(request: InputRequest): string {
    if (request.type === "tool-approval") {
      const toolName = request.toolName ?? "Unknown tool";

      // For file operations, try to extract the file path
      if (request.toolInput && typeof request.toolInput === "object") {
        const input = request.toolInput as Record<string, unknown>;
        const filePath = input.file_path ?? input.filePath ?? input.path;
        if (typeof filePath === "string") {
          // Extract just the filename from the path
          const fileName = basename(filePath);
          return `${toolName}: ${fileName}`;
        }
      }

      return `Run: ${toolName}`;
    }

    // For questions/choices, use the prompt text (truncated)
    return shorten(request.prompt ?? "Waiting for input");
  }

  private getDurationMs(
    startedAt: Date | undefined,
    timestamp: string,
  ): number {
    if (!startedAt) {
      return 0;
    }

    const endedAtMs = Date.parse(timestamp);
    const end = Number.isFinite(endedAtMs) ? endedAtMs : Date.now();
    return Math.max(0, end - startedAt.getTime());
  }

  /**
   * Clean up EventBus subscription.
   */
  dispose(): void {
    this.disposed = true;
    this.sessionsWithNotification.clear();
    this.textAsks.clear();
    this.processStates = new WeakMap();
    if (this.unsubscribe) {
      this.unsubscribe();
      this.unsubscribe = null;
    }
  }
}
