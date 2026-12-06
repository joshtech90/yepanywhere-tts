import { withOwnModelOnlyNote } from "@yep-anywhere/shared/own-model-only";
import { isSlashCommandSubmission } from "../sdk/slashCommandEmulation.js";
import type { UserMessage } from "../sdk/types.js";

/**
 * Live bridge for the per-session "own model only" switch. The session
 * metadata service publishes a lookup here so Process can check the switch at
 * each delivery boundary without plumbing the service through every process
 * constructor (same pattern as deferredDeliverySettings.ts).
 */
let lookup: (sessionId: string) => boolean = () => false;

export function publishOwnModelOnlyLookup(
  next: (sessionId: string) => boolean,
): void {
  lookup = next;
}

function isOwnModelOnlySession(sessionId: string): boolean {
  try {
    return lookup(sessionId);
  } catch {
    return false;
  }
}

/**
 * The provider-bound turn with exactly one current note: a turn prepared
 * again (after an interrupt) drops a note the switch no longer wants and never
 * gets a second one. Slash commands stay verbatim so their arguments do not
 * swallow the note.
 */
export function ownModelOnlyTurn(
  sessionId: string,
  message: UserMessage,
): UserMessage {
  if (isSlashCommandSubmission(message.text)) return message;
  const text = withOwnModelOnlyNote(
    message.text,
    isOwnModelOnlySession(sessionId),
  );
  return text === message.text ? message : { ...message, text };
}
