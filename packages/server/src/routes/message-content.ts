import type { Message } from "../supervisor/types.js";

/** A transcript message's content, nested SDK shape first. */
export function messageContent(message: Message): unknown {
  const nested = message.message as { content?: unknown } | undefined;
  return nested?.content ?? (message as { content?: unknown }).content;
}
