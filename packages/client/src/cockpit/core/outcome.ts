/**
 * How a finished session ended, in its own words. The agent decides the
 * meaning when it writes its closing line, so the Cockpit only reads a fixed
 * opening and never guesses:
 *
 *   Next step: Nichts, <reason>          → the job is done
 *   Next step: Abgebrochen, <reason> …   → the job could not be done
 *   Next step: <anything else>           → the user is needed
 *
 * A turn without that line has no outcome and stays a plain finished session.
 */
export type CockpitSessionOutcome = "done" | "needs-you" | "aborted";

// The server's excerpt strips bold and list markers; tolerate them anyway in
// case a provider path keeps them.
// Spaces only: a bare "Next step:" must not borrow the following line.
const NEXT_STEP = /^[ \t>*_-]*next step:[ \t*_]*(.+)$/gim;

export interface CockpitSessionClosing {
  outcome: CockpitSessionOutcome;
  /** What the closing line asks for, without its label. */
  nextStep: string;
}

export function cockpitSessionClosing(
  text: string | undefined,
): CockpitSessionClosing | undefined {
  if (!text) return undefined;
  let nextStep: string | undefined;
  // The last such line counts: a quoted earlier one must not decide.
  for (const match of text.matchAll(NEXT_STEP)) {
    nextStep = match[1]?.replace(/\*+/g, "").trim();
  }
  if (!nextStep) return undefined;
  const outcome: CockpitSessionOutcome = /^(nichts|nothing)\b/i.test(nextStep)
    ? "done"
    : /^(abgebrochen|aborted)\b/i.test(nextStep)
      ? "aborted"
      : "needs-you";
  return { outcome, nextStep };
}
