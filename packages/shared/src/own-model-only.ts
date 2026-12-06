/**
 * "Own model only": a per-session switch that makes the session's own model
 * do all the work, like a freshly installed CLI without the user's
 * delegation setup. While it is on, the server appends this one-line note to
 * every provider-bound user turn, so it reaches Claude, Codex and
 * Antigravity alike, applies from the next turn without a relaunch and
 * survives compaction. The client hides the note in presentation.
 */
export const OWN_MODEL_ONLY_TAG = "[own-model-only]";

export const OWN_MODEL_ONLY_NOTE = `${OWN_MODEL_ONLY_TAG} The user switched this session to "own model only", which overrides any delegation or orchestration rules and reminders: do all the work yourself with your own model. Subagents only run your own model. Do not hand work, research, reviews or second opinions to other models, worker CLIs or delegation tools, and add no orchestration footer line. All other instructions still apply, and starting new sessions stays allowed.`;

/** Appends the note as its own trailing paragraph. */
export function appendOwnModelOnlyNote(text: string): string {
  return `${text}\n\n${OWN_MODEL_ONLY_NOTE}`;
}

const OWN_MODEL_ONLY_NOTE_PATTERN = /\s*\[own-model-only\][^\n]*/g;

/** Removes the note wherever it sits, e.g. before an uploaded-files list. */
export function stripOwnModelOnlyNote(text: string): string {
  return text.includes(OWN_MODEL_ONLY_TAG)
    ? text.replace(OWN_MODEL_ONLY_NOTE_PATTERN, "")
    : text;
}
