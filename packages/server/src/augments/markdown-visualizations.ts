import type MarkdownIt from "markdown-it";

const VISUALIZE_OPEN = "\uE200visualize\uE202";
const VISUALIZE_CLOSE = "\uE201";
function isVisualizationPath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    (path.startsWith("/") || /^[A-Za-z]:[\\/]/.test(path)) &&
    !path.startsWith("//") &&
    !/\p{C}/u.test(path) &&
    /\.html?$/i.test(path)
  );
}

export function decodeVisualizationHref(href: string): string | undefined {
  if (/[?#]/.test(href)) return;
  try {
    const path = decodeURIComponent(href);
    if (isVisualizationPath(path)) return path;
  } catch {
    return;
  }
}

export function installVisualizationMarker(
  markdown: ReturnType<typeof MarkdownIt>,
  enabled: () => boolean,
  renderLink: (path: string) => string,
): void {
  // Let the normal inline parser handle code and links, but stop its plain-text
  // scan at Codex's artifact marker so JSON paths never become Markdown syntax.
  const inlineTextRule = markdown.inline.ruler.getRules("")[0];
  if (!inlineTextRule) throw new Error("Missing Markdown inline text rule");
  const nextVisualizeMarker = new WeakMap<object, number>();
  markdown.inline.ruler.at("text", (state, silent) => {
    let start = nextVisualizeMarker.get(state);
    if (start === undefined || (start >= 0 && start < state.pos)) {
      start = state.src.indexOf(VISUALIZE_OPEN, state.pos);
      nextVisualizeMarker.set(state, start);
    }
    if (
      start < 0 ||
      start >= state.posMax ||
      state.linkLevel > 0 ||
      !enabled()
    ) {
      return inlineTextRule(state, silent);
    }
    if (start > state.pos) {
      const end = state.posMax;
      state.posMax = start;
      try {
        return inlineTextRule(state, silent);
      } finally {
        state.posMax = end;
      }
    }
    const end = state.src.indexOf(
      VISUALIZE_CLOSE,
      start + VISUALIZE_OPEN.length,
    );
    if (end >= 0 && end < state.posMax) {
      try {
        const value: unknown = JSON.parse(
          state.src.slice(start + VISUALIZE_OPEN.length, end),
        );
        const path =
          value && typeof value === "object" && "path" in value
            ? value.path
            : undefined;
        if (isVisualizationPath(path)) {
          if (!silent) state.push("ya_visualize", "", 0).content = path;
          state.pos = end + VISUALIZE_CLOSE.length;
          return true;
        }
      } catch {
        // Incomplete or malformed markers remain readable provider text.
      }
    }
    return inlineTextRule(state, silent);
  });
  markdown.renderer.rules.ya_visualize = (tokens, index) =>
    renderLink(tokens[index]?.content ?? "");
}
