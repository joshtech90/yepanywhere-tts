import { describe, expect, it } from "vitest";
import { cockpitModelName } from "./modelLabel";

describe("cockpitModelName", () => {
  it("names Claude models by family and version", () => {
    expect(cockpitModelName("claude-opus-5-5")).toBe("Opus 5.5");
    expect(cockpitModelName("claude-haiku-4-5-20251001")).toBe("Haiku 4.5");
    expect(cockpitModelName("claude-fable-5-2[1m]")).toBe("Fable 5.2");
    expect(cockpitModelName("opus")).toBe("Opus");
  });

  it("names GPT models and keeps unknown ids", () => {
    expect(cockpitModelName("gpt-5.6-sol")).toBe("GPT-5.6 Sol");
    expect(cockpitModelName("gpt-6-luna")).toBe("GPT-6 Luna");
    expect(cockpitModelName("Standard")).toBe("Standard");
    expect(cockpitModelName("claude-")).toBe("claude-");
  });
});
