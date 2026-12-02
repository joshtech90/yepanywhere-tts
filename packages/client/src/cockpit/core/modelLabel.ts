const CLAUDE_FAMILY =
  /^(?:claude-)?(opus|sonnet|haiku|fable)(?:-(\d+)(?:[-.](\d+))?)?$/i;

function capitalize(word: string): string {
  return word.charAt(0).toLocaleUpperCase() + word.slice(1);
}

/**
 * A model id as people say it: "claude-opus-5-5" is "Opus 5.5",
 * "gpt-5.6-sol" is "GPT-5.6 Sol" (Joscha 02.12.2026: "Opus 5.5 · hoch"
 * instead of "Claude claude-opus-5-5 high"). Context suffixes such as
 * "[1m]" and release dates are dropped; unknown ids stay as they are.
 */
export function cockpitModelName(model: string): string {
  const id = model
    .trim()
    .replace(/\[[^\]]*\]$/, "")
    .replace(/-\d{8}$/, "");
  const claude = CLAUDE_FAMILY.exec(id);
  if (claude) {
    const [, family = "", major, minor] = claude;
    const version = major ? ` ${major}${minor ? `.${minor}` : ""}` : "";
    return `${capitalize(family.toLocaleLowerCase())}${version}`;
  }
  const gpt = /^gpt-([\d.]+[a-z]?)(?:-(.+))?$/i.exec(id);
  if (gpt) {
    const [, version, rest] = gpt;
    const words = rest ? rest.split("-").map(capitalize).join(" ") : "";
    return `GPT-${version}${words ? ` ${words}` : ""}`;
  }
  return id || model;
}
