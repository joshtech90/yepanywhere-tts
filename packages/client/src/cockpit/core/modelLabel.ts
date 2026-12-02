const FAMILY = "(opus|sonnet|haiku|fable)";
/** claude-opus-5-5, opus, claude-fable-5-2[1m], claude-haiku-4-5-20251001 */
const CLAUDE_CURRENT = new RegExp(
  `^(?:claude-)?${FAMILY}(?:-(\\d{1,2})(?:[-.](\\d{1,2}))?)?(?:-\\d{8})?(?:\\[[^\\]]*\\])?$`,
  "i",
);
/** claude-3-7-sonnet-20250219, claude-3-opus-20240229 */
const CLAUDE_LEGACY = new RegExp(
  `^claude-(\\d{1,2})(?:[-.](\\d{1,2}))?-${FAMILY}(?:-\\d{8})?(?:\\[[^\\]]*\\])?$`,
  "i",
);
const GPT = /^gpt-([\d.]+[a-z]?)(?:-([a-z][a-z0-9-]*))?$/i;

function capitalize(word: string): string {
  return word.charAt(0).toLocaleUpperCase() + word.slice(1);
}

function familyName(
  family: string,
  major: string | undefined,
  minor: string | undefined,
): string {
  const version = major ? ` ${major}${minor ? `.${minor}` : ""}` : "";
  return `${capitalize(family.toLocaleLowerCase())}${version}`;
}

/**
 * A model id as people say it: "claude-opus-5-5" is "Opus 5.5",
 * "claude-3-7-sonnet-20250219" is "Sonnet 3.7", "gpt-5.6-sol" is
 * "GPT-5.6 Sol" (Joscha 02.12.2026: "Opus 5.5 · hoch" instead of
 * "Claude claude-opus-5-5 high"). Ids it does not recognise stay exactly as
 * they are, so a custom model is never shortened into another name.
 */
export function cockpitModelName(model: string): string {
  const id = model.trim();
  const current = CLAUDE_CURRENT.exec(id);
  if (current) return familyName(current[1] ?? "", current[2], current[3]);
  const legacy = CLAUDE_LEGACY.exec(id);
  if (legacy) return familyName(legacy[3] ?? "", legacy[1], legacy[2]);
  const gpt = GPT.exec(id);
  if (gpt) {
    const [, version, rest] = gpt;
    const words = rest ? rest.split("-").map(capitalize).join(" ") : "";
    return `GPT-${version}${words ? ` ${words}` : ""}`;
  }
  return id || model;
}
