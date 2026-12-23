import type { Message } from "../types";

export type StreamProgressSource = "stream_event" | "streamed-assistant";

function hasTextOrThinking(block: unknown): boolean {
  if (!block || typeof block !== "object") return false;
  const { text, thinking } = block as Record<string, unknown>;
  return (
    (typeof text === "string" && text.length > 0) ||
    (typeof thinking === "string" && thinking.length > 0)
  );
}

export function visibleStreamProgressSource(
  message: Record<string, unknown>,
): StreamProgressSource | null {
  if (message.type === "assistant" && message._isStreaming === true) {
    const content = (message.message as Message["message"] | undefined)
      ?.content;
    const visible =
      typeof content === "string"
        ? content.length > 0
        : Array.isArray(content) && content.some(hasTextOrThinking);
    return visible ? "streamed-assistant" : null;
  }
  if (message.type !== "stream_event") return null;
  const event = message.event as Record<string, unknown> | undefined;
  if (event?.type === "content_block_delta" && hasTextOrThinking(event.delta))
    return "stream_event";
  if (
    event?.type === "content_block_start" &&
    hasTextOrThinking(event.content_block)
  )
    return "stream_event";
  return null;
}

export function getKnownStreamPayloadChars(
  data: Record<string, unknown>,
): number {
  if (typeof data.html === "string") return data.html.length;
  if (typeof data.suggestion === "string") return data.suggestion.length;
  const event = data.event;
  if (!event || typeof event !== "object") return 0;
  const delta = (event as Record<string, unknown>).delta;
  if (!delta || typeof delta !== "object") return 0;
  const deltaRecord = delta as Record<string, unknown>;
  if (typeof deltaRecord.text === "string") return deltaRecord.text.length;
  if (typeof deltaRecord.thinking === "string") {
    return deltaRecord.thinking.length;
  }
  return 0;
}
