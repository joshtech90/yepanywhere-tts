import type { SDKMessage as AgentSDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { isUserPromptMessage } from "@yep-anywhere/shared/transcript/messageProjection";
import type { Message } from "@yep-anywhere/shared/transcript/message";
import { describe, expect, it } from "vitest";
import { convertClaudeSdkMessage } from "../../../src/sdk/providers/claude-message-stream.js";

function liveUserRow(text: string, flags: Record<string, unknown> = {}) {
  return convertClaudeSdkMessage({
    type: "user",
    message: { role: "user", content: [{ type: "text", text }] },
    parent_tool_use_id: null,
    session_id: "session-1",
    uuid: "a1aef797-73d1-4f78-abec-e804183d98f2",
    ...flags,
  } as AgentSDKMessage);
}

describe("convertClaudeSdkMessage", () => {
  // Row shape captured from Claude Code 2.1.358 after a Skill tool call.
  it("marks a skill body as injected while it streams", () => {
    const row = liveUserRow(
      "Base directory for this skill: /skills/example\n\nDo the thing.",
      { isSynthetic: true },
    );

    expect(row.isMeta).toBe(true);
    expect(isUserPromptMessage(row as unknown as Message)).toBe(false);
  });

  it("leaves a typed prompt a prompt", () => {
    const row = liveUserRow("Do the thing.");

    expect(row).not.toHaveProperty("isMeta");
    expect(isUserPromptMessage(row as unknown as Message)).toBe(true);
  });
});
