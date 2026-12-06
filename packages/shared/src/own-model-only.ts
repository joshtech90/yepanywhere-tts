/**
 * "Own model only": a per-session switch that makes the session's own model
 * do all the work, like a freshly installed CLI without the user's
 * delegation setup. While it is on, the server appends this note as the last
 * paragraph of every provider-bound user turn, so it reaches Claude, Codex
 * and Antigravity alike, applies from the next turn without a relaunch and
 * survives compaction. Only the exact appended paragraph counts: the client
 * hides it in presentation, and typed text that merely mentions the tag
 * stays as written.
 */
export const OWN_MODEL_ONLY_NOTE = `[own-model-only] The user switched this session to "own model only", which overrides any delegation or orchestration rules and reminders: do all the work yourself with your own model. Subagents only run your own model. Do not hand work, research, reviews or second opinions to other models, worker CLIs or delegation tools, and add no orchestration footer line. All other instructions still apply, and starting new sessions stays allowed.`;

const NOTE_PARAGRAPH = `\n\n${OWN_MODEL_ONLY_NOTE}`;

/** Removes every appended note paragraph, e.g. before an uploads list. */
export function stripOwnModelOnlyNote(text: string): string {
  return text.includes(NOTE_PARAGRAPH)
    ? text.split(NOTE_PARAGRAPH).join("")
    : text;
}

/** The text with exactly one trailing note when `on`, else none. */
export function withOwnModelOnlyNote(text: string, on: boolean): string {
  const base = stripOwnModelOnlyNote(text);
  return on ? `${base}${NOTE_PARAGRAPH}` : base;
}
