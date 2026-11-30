export function hasUserVisibleStreamProgress(
  streamEvent: Record<string, unknown>,
): boolean {
  // "user-visible liveness": only content chunks that can render visible text/thinking
  // count as actual progress for stale->live transition.
  const eventType = streamEvent.type;
  if (typeof eventType !== "string") {
    return false;
  }

  if (eventType === "content_block_delta") {
    const delta = streamEvent.delta;
    if (!delta || typeof delta !== "object") {
      return false;
    }
    const text = (delta as Record<string, unknown>).text;
    const thinking = (delta as Record<string, unknown>).thinking;
    return (
      (typeof text === "string" && text.length > 0) ||
      (typeof thinking === "string" && thinking.length > 0)
    );
  }

  if (eventType === "content_block_start") {
    const contentBlock = streamEvent.content_block;
    if (!contentBlock || typeof contentBlock !== "object") {
      return false;
    }
    const text = (contentBlock as Record<string, unknown>).text;
    const thinking = (contentBlock as Record<string, unknown>).thinking;
    return (
      (typeof text === "string" && text.length > 0) ||
      (typeof thinking === "string" && thinking.length > 0)
    );
  }

  return false;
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
