import { normalizedJsonEqual } from "../../lib/clientSummaryEquality";
import type { InputRequest } from "../../types";
import { canonicalizeToolName } from "@yep-anywhere/shared/transcript/toolNames";
import type {
  CockpitAssistantEntry,
  CockpitToolEntry,
  CockpitTranscriptEntry,
  CockpitUserEntry,
} from "./sessionDetail";

type CockpitFoldWarning = "aborted" | "unfinished";

export interface CockpitFoldEntry {
  kind: "fold";
  key: string;
  expanded: boolean;
  steps: number;
  notes: number;
  failed?: number;
  warning?: CockpitFoldWarning;
  canExpand?: false;
}

export const COCKPIT_LIVE_KEY = "\0live";

export interface CockpitLiveEntry {
  kind: "live";
  key: string;
  expanded: boolean;
  steps: number;
  recentSteps: readonly CockpitToolEntry[];
  anchorKey: string;
  disclosureKey: string;
  note?: CockpitAssistantEntry;
  startedAt?: string;
}

export type CockpitDisplayEntry =
  | CockpitTranscriptEntry
  | CockpitFoldEntry
  | CockpitLiveEntry;

export function isCockpitFoldControl(
  entry: CockpitDisplayEntry,
): entry is CockpitFoldEntry | CockpitLiveEntry {
  return entry.kind === "fold" || entry.kind === "live";
}

export interface CockpitTurnFoldOptions {
  expandedFoldKeys: ReadonlySet<string>;
  /** Compact the latest work into a live block, including while held open. */
  latestTurnOpen: boolean;
  waitingForInput?: boolean;
  inputRequest?: InputRequest | null;
}

interface Turn {
  prompt: CockpitUserEntry | null;
  body: CockpitTranscriptEntry[];
}

const CONVERSATION_TOOLS = new Set(["AskUserQuestion", "ExitPlanMode"]);
const DELIVERY_TOOLS = new Set([
  "request_user_input_async",
  "send_message_to_user_async",
  "send_user_message_async",
]);

function staysVisible(entry: CockpitTranscriptEntry): boolean {
  if (entry.kind === "boundary") return true;
  if (entry.kind === "assistant") return entry.direct === true;
  if (entry.kind !== "tool") return false;
  const item = entry.sourceItems?.[0];
  return (
    item?.type === "tool_call" &&
    CONVERSATION_TOOLS.has(canonicalizeToolName(item.toolName))
  );
}

function hasText(
  entry: CockpitTranscriptEntry | undefined,
): entry is CockpitAssistantEntry {
  return entry?.kind === "assistant" && entry.text.length > 0;
}

function interruptedText(entry: CockpitTranscriptEntry): boolean {
  return (
    entry.kind === "assistant" &&
    entry.text.some((segment) => segment.abortedMidStream)
  );
}

// A compacted answer retains its original row identity across live updates.
const answersWithoutThinking = new WeakMap<
  CockpitAssistantEntry,
  CockpitAssistantEntry
>();

function withoutThinking(entry: CockpitAssistantEntry): CockpitAssistantEntry {
  if (entry.thinking.length === 0) return entry;
  let answer = answersWithoutThinking.get(entry);
  if (!answer) {
    answer = { ...entry, thinking: [] };
    answersWithoutThinking.set(entry, answer);
  }
  return answer;
}

function foldKey(last: CockpitTranscriptEntry): string {
  // Earlier pages can add items to the answer group without changing the last
  // segment, which keeps the expanded fold open while history loads.
  const textId = last.kind === "assistant" ? last.text.at(-1)?.id : undefined;
  return `${textId ?? last.key}\0fold`;
}

const foldsByLastEntry = new WeakMap<
  CockpitTranscriptEntry,
  CockpitFoldEntry
>();

function finishedControl(
  last: CockpitTranscriptEntry,
  expandedFoldKeys: ReadonlySet<string>,
  counts: Pick<
    CockpitFoldEntry,
    "steps" | "notes" | "failed" | "warning" | "canExpand"
  >,
): CockpitFoldEntry {
  const key = foldKey(last);
  const expanded = counts.canExpand !== false && expandedFoldKeys.has(key);
  const previous = foldsByLastEntry.get(last);
  if (
    previous &&
    previous.expanded === expanded &&
    previous.steps === counts.steps &&
    previous.notes === counts.notes &&
    previous.failed === counts.failed &&
    previous.warning === counts.warning &&
    previous.canExpand === counts.canExpand
  ) {
    return previous;
  }
  const fold: CockpitFoldEntry = { kind: "fold", key, expanded, ...counts };
  foldsByLastEntry.set(last, fold);
  return fold;
}

function lastIndex<T>(items: readonly T[], matches: (item: T) => boolean) {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index];
    if (item !== undefined && matches(item)) return index;
  }
  return -1;
}

function isInterruptMarker(entry: CockpitTranscriptEntry): boolean {
  return (
    entry.kind === "user" &&
    /^\[Request interrupted by user(?: for tool use)?\]$/.test(entry.text)
  );
}

function inspectTurnEnd(body: readonly CockpitTranscriptEntry[]) {
  const workIndex = lastIndex(
    body,
    (entry) => entry.kind !== "boundary" && !isInterruptMarker(entry),
  );
  const last = body[workIndex];
  const endedWithError = body
    .slice(workIndex + 1)
    .some((entry) => entry.kind === "boundary" && entry.subtype === "error");
  const aborted = body.some((entry) => entry.turnAborted);
  const marker = body.some(isInterruptMarker);
  const cutOff = body.some(interruptedText);
  const answer =
    !aborted &&
    !marker &&
    !endedWithError &&
    hasText(last) &&
    !last.isStreaming &&
    !interruptedText(last)
      ? last
      : undefined;
  const stoppedOnTool =
    last?.kind === "tool" &&
    (last.tool.status === "aborted" || last.tool.shell?.interrupted);
  return {
    last,
    answer,
    aborted,
    cutOff,
    stopped: aborted || marker || cutOff || stoppedOnTool,
  };
}

function foldFinishedTurn(
  turn: Turn,
  expandedFoldKeys: ReadonlySet<string>,
  waitingTools: ReadonlySet<CockpitToolEntry>,
  followedByPrompt: boolean,
): CockpitDisplayEntry[] {
  const { prompt, body } = turn;
  const head = prompt ? [prompt] : [];
  const { last, answer, aborted, cutOff, stopped } = inspectTurnEnd(body);
  if (!last) return [...head, ...body];

  const interjected = !answer && followedByPrompt && (!aborted || cutOff);
  const awaitingInput =
    !answer &&
    body.some((entry) => entry.kind === "tool" && waitingTools.has(entry));
  const warning =
    answer || interjected || awaitingInput
      ? undefined
      : stopped
        ? "aborted"
        : "unfinished";
  const lastNote = warning ? body[lastIndex(body, hasText)] : undefined;
  const lastTool = warning
    ? body[lastIndex(body, (entry) => entry.kind === "tool")]
    : undefined;
  const collapsed: CockpitTranscriptEntry[] = [];
  let steps = 0;
  let failed = 0;
  let notes = 0;
  let hidesSomething = false;
  for (const entry of body) {
    if (
      staysVisible(entry) ||
      (entry.kind === "tool" && waitingTools.has(entry))
    ) {
      collapsed.push(entry);
      continue;
    }
    if (entry === answer) {
      const shown = withoutThinking(answer);
      collapsed.push(shown);
      hidesSomething ||= shown !== answer;
      continue;
    }
    if (entry.kind === "tool") {
      steps += 1;
      if (entry.tool.status !== "complete") failed += 1;
    } else if (hasText(entry)) {
      notes += 1;
    }
    if (entry === lastTool || entry === lastNote) {
      const shown = hasText(entry) ? withoutThinking(entry) : entry;
      collapsed.push(shown);
      hidesSomething ||= shown !== entry;
    } else {
      hidesSomething = true;
    }
  }

  if (!warning && !hidesSomething) return [...head, ...body];
  const fold = finishedControl(last, expandedFoldKeys, {
    steps,
    notes,
    ...(interjected && failed > 0 ? { failed } : {}),
    ...(warning ? { warning } : {}),
    ...(!hidesSomething ? { canExpand: false as const } : {}),
  });
  return [...head, fold, ...(fold.expanded ? body : collapsed)];
}

const liveByOrigin = new WeakMap<CockpitTranscriptEntry, CockpitLiveEntry>();

function liveControl(
  origin: CockpitTranscriptEntry,
  disclosureKey: string,
  expanded: boolean,
  preview: Pick<
    CockpitLiveEntry,
    "steps" | "recentSteps" | "note" | "startedAt"
  >,
): CockpitLiveEntry {
  const key = COCKPIT_LIVE_KEY;
  const previous = liveByOrigin.get(origin);
  if (
    previous &&
    previous.expanded === expanded &&
    previous.disclosureKey === disclosureKey &&
    previous.steps === preview.steps &&
    previous.startedAt === preview.startedAt &&
    previous.note === preview.note &&
    previous.recentSteps.length === preview.recentSteps.length &&
    previous.recentSteps.every(
      (step, index) => step === preview.recentSteps[index],
    )
  ) {
    return previous;
  }
  const live: CockpitLiveEntry = {
    kind: "live",
    key,
    anchorKey: origin.key,
    disclosureKey,
    expanded,
    ...preview,
  };
  liveByOrigin.set(origin, live);
  return live;
}

function liveSegmentKey(segmentId: string): string {
  return `\0segment\0${segmentId}${COCKPIT_LIVE_KEY}`;
}

function liveDisclosureKey(entry: CockpitTranscriptEntry): string {
  const segmentId =
    entry.kind === "assistant"
      ? (entry.text.at(-1)?.id ?? entry.thinking.at(-1)?.id)
      : undefined;
  return segmentId
    ? liveSegmentKey(segmentId)
    : `${entry.key}${COCKPIT_LIVE_KEY}`;
}

function matchesLiveDisclosure(entry: CockpitTranscriptEntry, key: string) {
  return (
    key === `${entry.key}${COCKPIT_LIVE_KEY}` ||
    (entry.kind === "assistant" &&
      (entry.text.some((segment) => liveSegmentKey(segment.id) === key) ||
        entry.thinking.some((segment) => liveSegmentKey(segment.id) === key)))
  );
}

function compactLiveTurn(
  { prompt, body }: Turn,
  expandedFoldKeys: ReadonlySet<string>,
  waitingTools: ReadonlySet<CockpitToolEntry>,
): CockpitDisplayEntry[] {
  const origin = prompt ?? body[0];
  if (!origin) return [];
  const lastToolIndex = lastIndex(body, (entry) => entry.kind === "tool");
  const rows: CockpitDisplayEntry[] = prompt ? [prompt] : [];
  const recentSteps: CockpitToolEntry[] = [];
  let note: CockpitAssistantEntry | undefined;
  let steps = 0;
  let controlIndex = -1;
  let firstCompactedIndex = -1;
  for (const [index, entry] of body.entries()) {
    if (
      staysVisible(entry) ||
      (entry.kind === "tool" && waitingTools.has(entry))
    ) {
      rows.push(entry);
      continue;
    }
    const trailingText = index > lastToolIndex && hasText(entry);
    if (trailingText && entry.thinking.length === 0) {
      rows.push(entry);
      continue;
    }
    if (controlIndex < 0) {
      controlIndex = rows.length;
      firstCompactedIndex = index;
    }
    if (entry.kind === "tool") {
      steps += 1;
      if (
        (entry.tool.status === "complete" || entry.tool.status === "pending") &&
        DELIVERY_TOOLS.has(entry.tool.displayName)
      )
        continue;
      if (recentSteps.length === 3) recentSteps.shift();
      recentSteps.push(entry);
    } else if (trailingText) {
      rows.push(withoutThinking(entry));
    } else if (hasText(entry)) {
      note = entry;
    }
  }

  if (controlIndex < 0) return rows;
  const savedKey = [...expandedFoldKeys].find((key) =>
    key.endsWith(COCKPIT_LIVE_KEY),
  );
  const expanded =
    savedKey !== undefined &&
    (matchesLiveDisclosure(origin, savedKey) ||
      body.some((entry) => matchesLiveDisclosure(entry, savedKey)));
  const live = liveControl(
    origin,
    expanded ? savedKey : liveDisclosureKey(origin),
    expanded,
    {
      steps,
      recentSteps,
      note,
      startedAt:
        origin.timestamp ?? body.find((entry) => entry.timestamp)?.timestamp,
    },
  );
  if (!live.expanded) {
    rows.splice(controlIndex, 0, live);
    return rows;
  }
  return [
    ...(prompt ? [prompt] : []),
    ...body.slice(0, firstCompactedIndex),
    live,
    ...body.slice(firstCompactedIndex),
  ];
}

function splitTurns(entries: readonly CockpitTranscriptEntry[]): Turn[] {
  const turns: Turn[] = [];
  let current: Turn = { prompt: null, body: [] };
  for (const entry of entries) {
    if (
      (entry.kind === "user" && !isInterruptMarker(entry)) ||
      entry.turnStart
    ) {
      if (current.prompt || current.body.length > 0) turns.push(current);
      current =
        entry.kind === "user"
          ? { prompt: entry, body: [] }
          : { prompt: null, body: [entry] };
    } else {
      current.body.push(entry);
    }
  }
  if (current.prompt || current.body.length > 0) turns.push(current);
  return turns;
}

function findWaitingTools(
  entries: readonly CockpitTranscriptEntry[],
  opts: CockpitTurnFoldOptions,
): ReadonlySet<CockpitToolEntry> {
  const request = opts.inputRequest;
  if (!request && !opts.waitingForInput) return new Set<CockpitToolEntry>();
  const unresolved: CockpitToolEntry[] = [];
  let match: CockpitToolEntry | undefined;
  let latestPrompt = true;
  for (let index = entries.length - 1; index >= 0; index -= 1) {
    const entry = entries[index];
    if (entry?.kind === "user" && !isInterruptMarker(entry))
      latestPrompt = false;
    if (entry?.kind !== "tool") continue;
    const item = entry.sourceItems?.[0];
    if (request && item?.id === request.id) return new Set([entry]);
    if (entry.tool.status !== "pending" && entry.tool.status !== "incomplete")
      continue;
    if (latestPrompt) unresolved.push(entry);
    if (
      !match &&
      request?.toolName &&
      item?.type === "tool_call" &&
      canonicalizeToolName(item.toolName) ===
        canonicalizeToolName(request.toolName) &&
      (request.toolInput === undefined ||
        normalizedJsonEqual(request.toolInput, item.toolInput))
    ) {
      match = entry;
    }
  }
  // Approval can arrive before its tool_use, or without provider tool details.
  // Keep the unresolved candidates visible until we can identify the call.
  return new Set(match ? [match] : unresolved);
}

/** Projects the conversation without changing any canonical transcript row. */
export function foldCockpitTurns(
  entries: readonly CockpitTranscriptEntry[],
  options: CockpitTurnFoldOptions,
) {
  const { expandedFoldKeys, latestTurnOpen } = options;
  const turns = splitTurns(entries);
  const waitingTools = findWaitingTools(entries, options);
  const firstOpenTurn = latestTurnOpen
    ? Math.max(
        0,
        lastIndex(turns, (turn) => turn.prompt !== null),
      )
    : turns.length;
  // A background wake can start fresh work after an already finished answer.
  const firstLiveTurn =
    firstOpenTurn +
    lastIndex(turns.slice(firstOpenTurn, -1), (turn) =>
      Boolean(inspectTurnEnd(turn.body).answer),
    ) +
    1;
  const firstAnswers = new Set<string>();
  const visibleEntries: CockpitDisplayEntry[] = [];
  function appendRows(rows: CockpitDisplayEntry[]) {
    const firstAnswer = rows.find(
      (row) => row.kind === "assistant" && hasText(row),
    );
    if (firstAnswer) firstAnswers.add(firstAnswer.key);
    for (const row of rows) visibleEntries.push(row);
  }

  for (let index = 0; index < firstLiveTurn; index += 1) {
    const turn = turns[index];
    if (!turn) continue;
    appendRows(
      foldFinishedTurn(
        turn,
        expandedFoldKeys,
        waitingTools,
        Boolean(turns[index + 1]?.prompt),
      ),
    );
  }
  const open = turns[firstLiveTurn];
  const liveTools = new Set<CockpitToolEntry>();
  if (open) {
    const body = turns.slice(firstLiveTurn).flatMap((turn) => turn.body);
    for (const entry of body) {
      if (entry.kind === "tool") liveTools.add(entry);
    }
    appendRows(
      compactLiveTurn(
        { prompt: open.prompt, body },
        expandedFoldKeys,
        waitingTools,
      ),
    );
  }
  return { visibleEntries, firstAnswers, waitingTools, liveTools };
}
