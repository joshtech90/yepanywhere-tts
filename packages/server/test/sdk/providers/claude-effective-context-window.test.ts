import { describe, expect, it } from "vitest";
import { ClaudeEffectiveContextWindow } from "../../../src/sdk/providers/claude-effective-context-window.js";
import type { SDKMessage } from "../../../src/sdk/types.js";

const model = "claude-opus-5-6";

/** Runs one result per answer through a single Claude process's observer. */
async function windowsFor(...answers: (number | "fails" | "silent")[]) {
  let answer: (typeof answers)[number] | undefined;
  const observer = new ClaudeEffectiveContextWindow(async () => {
    if (answer === "silent") return new Promise<never>(() => {});
    if (typeof answer !== "number") throw new Error("control request failed");
    return { model, rawMaxTokens: answer };
  }, 10);
  const windows: unknown[] = [];
  for (answer of answers) {
    const result: SDKMessage = {
      type: "result",
      modelUsage: { [model]: { contextWindow: 1_000_000 } },
    };
    await observer.attachTo(result);
    windows.push(result.effectiveContextWindow);
  }
  return windows;
}

describe("ClaudeEffectiveContextWindow", () => {
  it("takes a lowered window at once, and a full one only after the first turn", async () => {
    expect(await windowsFor(400_000, 1_000_000)).toEqual([
      { model, contextWindow: 400_000 },
      { model, contextWindow: 1_000_000 },
    ]);
    expect(await windowsFor(1_000_000, 400_000)).toEqual([
      null,
      { model, contextWindow: 400_000 },
    ]);
  });

  it("releases the result as unknown when Claude fails or stays silent", async () => {
    expect(await windowsFor(400_000, "fails", "silent")).toEqual([
      { model, contextWindow: 400_000 },
      null,
      null,
    ]);
  });
});
