import { expect, it } from "vitest";
import {
  buildEffectiveAgentContext,
  splitCockpitVisualizationHint,
} from "../src/agent-context.js";

it("separates the native Cockpit hint without rewriting other instructions", () => {
  const operatorText = "  Keep exact spacing.  ";
  const context = buildEffectiveAgentContext({
    globalInstructions: operatorText,
    hints: { cockpitVisualizations: true },
  });
  expect(splitCockpitVisualizationHint(context)).toEqual({
    hint: expect.stringContaining(
      '[Hardware comparison](</absolute/path/hardware.html> "yep-visualize")',
    ),
    remaining: operatorText,
  });
  expect(splitCockpitVisualizationHint(operatorText)).toEqual({
    remaining: operatorText,
  });
});
