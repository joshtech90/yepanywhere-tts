import type { CockpitTranscriptEntry } from "./sessionDetail";

/**
 * Sent to the current session so its own agent writes the handoff; it knows
 * the work better than any outside summary.
 */
export const COCKPIT_HANDOFF_PROMPT = [
  "Fasse den aktuellen Arbeitsstand dieser Sitzung als Übergabe an eine neue Sitzung zusammen.",
  "Die neue Sitzung kennt diesen Verlauf nicht. Schreibe nur die Übergabe, stelle keine Rückfragen und arbeite nicht weiter.",
  "",
  "Gliederung:",
  "1. Ziel und Auftrag",
  "2. Erledigt (mit Dateien, Befehlen, Commits)",
  "3. Aktueller Stand und offene Punkte",
  "4. Wichtige Entscheidungen, Regeln und Fallen",
  "5. Der nächste konkrete Schritt",
  "",
  "Knapp, vollständig, auf Deutsch.",
].join("\n");

/** Lines a stop hook or reply convention appends that do not belong in it. */
const TRAILER = /^\s*(\*\*Next step:\*\*|Orchestrierung:)/i;

function assistantText(entry: CockpitTranscriptEntry): string {
  if (entry.kind !== "assistant") return "";
  return entry.text
    .map((segment) => segment.text.trim())
    .filter(Boolean)
    .join("\n\n");
}

/**
 * The finished answer to the handoff prompt: the last assistant text after the
 * latest user entry carrying the prompt. Null while it is missing or still
 * streaming.
 */
export function extractCockpitHandoffSummary(
  entries: readonly CockpitTranscriptEntry[],
  prompt: string = COCKPIT_HANDOFF_PROMPT,
): string | null {
  let start = -1;
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry?.kind === "user" && entry.text.trim() === prompt.trim()) {
      start = index;
      break;
    }
  }
  if (start < 0) return null;
  for (let index = entries.length - 1; index > start; index -= 1) {
    const entry = entries[index];
    if (entry?.kind !== "assistant") continue;
    if (entry.isStreaming) return null;
    const text = assistantText(entry)
      .split("\n")
      .filter((line) => !TRAILER.test(line))
      .join("\n")
      .trim();
    if (text) return text;
  }
  return null;
}

/** First message of the new session: context, the handoff, and the ask. */
export function buildCockpitHandoffMessage(input: {
  summary: string;
  sourceTitle: string;
}): string {
  return [
    `Übernimm die Arbeit aus der vorherigen Sitzung „${input.sourceTitle}“. Hier ist ihre Übergabe:`,
    "",
    input.summary.trim(),
    "",
    "Prüfe den Stand kurz und fahre dann mit dem nächsten Schritt fort.",
  ].join("\n");
}

/**
 * First message of a session that takes over from one that broke off and can
 * no longer write its own handoff: it reads the stored transcript instead.
 */
export function buildCockpitResumeMessage(input: {
  sourceTitle: string;
  transcriptPath: string;
}): string {
  return [
    `Die Sitzung „${input.sourceTitle}“ ist abgebrochen. Übernimm ihre Arbeit.`,
    "",
    `Ihr Verlauf liegt hier: ${input.transcriptPath}`,
    "Lies zuerst darin den ursprünglichen Auftrag, alle Nachrichten des Nutzers und das Ende. Die Datei kann sehr lang sein, werte sie deshalb gezielt aus.",
    "Prüfe am echten Stand, was schon erledigt ist, und wiederhole nichts, was bereits nach außen gegangen ist.",
    "Führe die Arbeit dann an derselben Stelle zu Ende. Es gelten dieselben Freigaben und Grenzen wie dort.",
  ].join("\n");
}

/** From this context use on the handoff is offered as a visible button. */
export const COCKPIT_HANDOFF_FULL_PERCENT = 80;

/**
 * When to offer "start fresh" outside the menu: the last turn failed for a
 * reason a retry does not cure (such as a prompt the model refuses as too
 * long), or the context is nearly full. Rate limits, overload, network and
 * server errors are left out: a new session would hit them the same way, and
 * a retry here is the better answer.
 */
export function cockpitHandoffSuggestion({
  runtime,
  contextPercent,
}: {
  runtime: { kind: string; reason?: string } | null | undefined;
  contextPercent: number | null | undefined;
}): "crashed" | "full" | undefined {
  if (runtime?.kind === "terminal" && runtime.reason === "unknown") {
    return "crashed";
  }
  if (
    typeof contextPercent === "number" &&
    contextPercent >= COCKPIT_HANDOFF_FULL_PERCENT
  ) {
    return "full";
  }
  return undefined;
}
