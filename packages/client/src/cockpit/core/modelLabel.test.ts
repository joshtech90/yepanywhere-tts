import { describe, expect, it } from "vitest";
import { cockpitModelName } from "./modelLabel";

describe("cockpitModelName", () => {
  it("names Claude models by family and version", () => {
    expect(cockpitModelName("claude-opus-5-5")).toBe("Opus 5.5");
    expect(cockpitModelName("claude-haiku-4-5-20251001")).toBe("Haiku 4.5");
    expect(cockpitModelName("claude-fable-5-2[1m]")).toBe("Fable 5.2");
    expect(cockpitModelName("opus")).toBe("Opus");
    expect(cockpitModelName("claude-opus-4-20250514")).toBe("Opus 4");
    expect(cockpitModelName("claude-opus-4.8")).toBe("Opus 4.8");
    expect(cockpitModelName("claude-3-7-sonnet-20250219")).toBe("Sonnet 3.7");
    expect(cockpitModelName("claude-3-opus-20240229")).toBe("Opus 3");
  });

  it("names GPT models and keeps unknown ids", () => {
    expect(cockpitModelName("gpt-5.6-sol")).toBe("GPT-5.6 Sol");
    expect(cockpitModelName("gpt-6-luna")).toBe("GPT-6 Luna");
    expect(cockpitModelName("Standard")).toBe("Standard");
    expect(cockpitModelName("claude-")).toBe("claude-");
    expect(cockpitModelName("custom/model-20261202[preview]")).toBe(
      "custom/model-20261202[preview]",
    );
  });
});
