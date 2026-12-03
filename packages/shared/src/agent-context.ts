export interface AgentContextHints {
  latexMathRendering?: boolean;
  cockpitVisualizations?: boolean | null;
}

export const COCKPIT_VISUALIZATION_HINT = [
  "[Cockpit visualizations]",
  "The user's client can show a small chart inside your answer. Add one on your own initiative when numbers develop over time or values are compared and a picture makes the answer clearly easier to understand, for example how savings grow over 20 years at 7 % return. Skip it for simple questions, and still state the key result as short text.",
  'For a chart, save a small self-contained HTML file in the project using inline CSS and JavaScript, without external files or network requests. At the intended position in your answer, put a standalone Markdown link with the title "yep-visualize", for example [Hardware comparison](</absolute/path/hardware.html> "yep-visualize"). Use one paragraph per visualization, with explanatory text before, between or after the links.',
  "To show an image or screenshot, put it in your answer as a Markdown image with its absolute path, for example ![Login page](</absolute/path/login.png>).",
  "This supersedes any earlier Cockpit visualization hint.",
].join("\n");

export const COCKPIT_VISUALIZATION_DISABLED =
  "[Cockpit visualizations]\nThe user has disabled the Cockpit visualization hint. Use ordinary file links for charts unless the current user's message requests a visualization marker explicitly. This supersedes any earlier Cockpit visualization hint.";

export function splitCockpitVisualizationHint(context: string | undefined): {
  hint?: string;
  remaining?: string;
} {
  for (const hint of [
    COCKPIT_VISUALIZATION_HINT,
    COCKPIT_VISUALIZATION_DISABLED,
  ]) {
    if (context === hint) return { hint };
    const prefix = `${hint}\n\n`;
    if (context?.startsWith(prefix))
      return { hint, remaining: context.slice(prefix.length) };
  }
  return { remaining: context };
}

export const LATEX_MATH_RENDERING_CLIENT_CAPABILITY =
  "The client renders Markdown, including LaTeX math. Prefer \\( ... \\) for inline math and \\[ ... \\] for display math. Use LaTeX notation where it improves clarity.";

export function buildEffectiveAgentContext({
  globalInstructions,
  hints,
}: {
  globalInstructions?: string | null;
  hints?: AgentContextHints | null;
}): string | undefined {
  const rawGlobalInstructions = globalInstructions || "";
  const trimmedGlobalInstructions = rawGlobalInstructions.trim();
  const clientCapabilities: string[] = [];

  if (hints?.latexMathRendering) {
    clientCapabilities.push(LATEX_MATH_RENDERING_CLIENT_CAPABILITY);
  }

  const sections: string[] = [];
  if (hints?.cockpitVisualizations === true)
    sections.push(COCKPIT_VISUALIZATION_HINT);
  if (hints?.cockpitVisualizations === false)
    sections.push(COCKPIT_VISUALIZATION_DISABLED);
  if (clientCapabilities.length > 0) {
    sections.push(`[Client capabilities]\n${clientCapabilities.join("\n")}`);
    if (trimmedGlobalInstructions) {
      sections.push(`[Global instructions]\n${trimmedGlobalInstructions}`);
    }
  } else if (rawGlobalInstructions) {
    sections.push(rawGlobalInstructions);
  }

  return sections.join("\n\n") || undefined;
}
