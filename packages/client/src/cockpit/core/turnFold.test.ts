import { describe, expect, it } from "vitest";
import {
  type CockpitAssistantEntry,
  type CockpitBoundaryEntry,
  type CockpitToolEntry,
  type CockpitTranscriptEntry,
  type CockpitUserEntry,
  createCockpitTranscriptEntries,
} from "./sessionDetail";
import { COCKPIT_LIVE_KEY, foldCockpitTurns as projectTurns } from "./turnFold";

function foldCockpitTurns(...args: Parameters<typeof projectTurns>) {
  return projectTurns(...args).visibleEntries;
}

function createUserEntry(key: string, text = "User prompt"): CockpitUserEntry {
  return {
    kind: "user",
    key,
    text,
  };
}

function createToolEntry(
  key: string,
  toolName = "Bash",
  id = `tool-call-${key}`,
  status: CockpitToolEntry["tool"]["status"] = "complete",
): CockpitToolEntry {
  return {
    kind: "tool",
    key,
    tool: {
      displayName: toolName,
      files: [],
      kind: "generic",
      rawInput: "",
      rawResult: "",
      recognized: true,
      shell: null,
      status,
      summary: "Tool summary",
    },
    sourceItems: [
      {
        type: "tool_call",
        id,
        toolName,
        toolInput: {},
        status,
        sourceMessages: [],
      },
    ],
  };
}

function createAssistantEntry(
  key: string,
  options: {
    text?: string;
    thinking?: string;
    isStreaming?: boolean;
    abortedMidStream?: boolean;
    hasText?: boolean;
  } = {},
): CockpitAssistantEntry {
  const isStreaming = options.isStreaming ?? false;
  const abortedMidStream = options.abortedMidStream ?? false;
  const hasText = options.hasText ?? true;

  return {
    kind: "assistant",
    key,
    text: hasText
      ? [
          {
            id: `text-${key}`,
            text: options.text ?? "Assistant response",
            isStreaming,
            abortedMidStream,
          },
        ]
      : [],
    thinking: options.thinking
      ? [
          {
            id: `thinking-${key}`,
            text: options.thinking,
            status: "complete",
          },
        ]
      : [],
    spokenText: "",
    isStreaming,
  };
}

function createBoundaryEntry(
  key: string,
  subtype: "compact_boundary" | "status" = "compact_boundary",
): CockpitBoundaryEntry {
  return {
    kind: "boundary",
    key,
    subtype,
  };
}

describe("foldCockpitTurns", () => {
  it("keeps direct questions and notices separate from work during and after a turn", () => {
    const text = (id: string, value: string, direct = false) => ({
      type: "text" as const,
      id,
      text: value,
      sourceBlockIndex: 0,
      sourceMessages: [
        {
          uuid: id,
          ...(direct && { codexAgentMessageDelivery: "async" as const }),
        },
      ],
    });
    const title = "Which format?";
    const second = "Backup format?";
    const question = `Anything else?\n\n${title}\n- PDF\n- HTML\n\n${second}\n- PDF\n- HTML`;
    const notice = "The original file is locked.";
    const entries = createCockpitTranscriptEntries({
      sourceKey: "local",
      sessionId: "session",
      renderItems: [
        { type: "user_prompt", id: "p", content: "Export", sourceMessages: [] },
        {
          type: "tool_call",
          id: "ask",
          toolName: "request_user_input_async",
          toolInput: {},
          status: "complete",
          sourceMessages: [],
        },
        {
          ...text("ask-0", `${title}\n\n${second}\n- PDF\n- HTML`),
          augmentHtml: "<p>Which format?</p>",
          sourceMessages: [
            {
              uuid: "ask",
              codexAgentMessageDelivery: "async",
              codexAsyncQuestions: [
                { title: "Anything else?", options: null },
                { title, options: ["PDF", "HTML"] },
                { title: second, options: ["PDF", "HTML"] },
              ],
            },
          ],
        },
        {
          type: "thinking",
          id: "t",
          thinking: "Plan",
          status: "complete",
          sourceBlockIndex: 0,
          sourceMessages: [],
        },
        text("progress", "Checking the file."),
        text("notice", notice, true),
        {
          type: "tool_call",
          id: "check",
          toolName: "Read",
          toolInput: {},
          status: "complete",
          sourceMessages: [],
        },
      ],
    });
    const compact = { expandedFoldKeys: new Set<string>() };
    const live = foldCockpitTurns(entries, {
      ...compact,
      latestTurnOpen: true,
    });
    expect(live).toMatchObject([
      { kind: "user" },
      {
        kind: "live",
        recentSteps: [{ tool: { displayName: "Read" } }],
        note: { spokenText: "Checking the file." },
      },
      { spokenText: question, thinking: [] },
      { spokenText: notice, thinking: [] },
    ]);
    const shown = live[2];
    if (shown?.kind !== "assistant") throw new Error("Missing question");
    expect(shown.text[0]?.augmentHtml).toBeUndefined();
    const answer = createAssistantEntry("answer");
    const done = [...entries, answer];
    const closed = foldCockpitTurns(done, {
      ...compact,
      latestTurnOpen: false,
    });
    expect(closed).toMatchObject([
      { kind: "user" },
      { kind: "fold", notes: 1 },
      { spokenText: question, thinking: [] },
      { spokenText: notice, thinking: [] },
      answer,
    ]);
    const fold = closed[1];
    if (fold?.kind !== "fold") throw new Error("Missing fold");
    const expanded = foldCockpitTurns(done, {
      latestTurnOpen: false,
      expandedFoldKeys: new Set([fold.key]),
    });
    expect(expanded.slice(2)).toEqual(done.slice(1));
  });

  it("collapses a finished turn with tools, interim assistant text, and final answer", () => {
    const prompt = createUserEntry("user-1", "Summarize the repository");
    const tool1 = createToolEntry("tool-1", "Bash");
    const interimNote = createAssistantEntry("asst-note", {
      text: "Checking repository structure...",
    });
    const tool2 = createToolEntry("tool-2", "ReadFile");
    const finalAnswer = createAssistantEntry("asst-final", {
      text: "The summary is complete.",
    });

    const entries: CockpitTranscriptEntry[] = [
      prompt,
      tool1,
      interimNote,
      tool2,
      finalAnswer,
    ];

    const result = foldCockpitTurns(entries, {
      expandedFoldKeys: new Set(),
      latestTurnOpen: false,
    });

    expect(result).toEqual([
      prompt,
      {
        kind: "fold",
        key: "text-asst-final\0fold",
        expanded: false,
        steps: 2,
        notes: 1,
      },
      finalAnswer,
    ]);
  });

  it("strips thinking from the final answer and maintains stable object identity across calls", () => {
    const prompt = createUserEntry("user-1");
    const tool = createToolEntry("tool-1");
    const finalAnswerWithThinking = createAssistantEntry("asst-final", {
      text: "Here is your answer.",
      thinking: "Let me consider edge cases first...",
    });

    const entries: CockpitTranscriptEntry[] = [
      prompt,
      tool,
      finalAnswerWithThinking,
    ];

    const firstRun = foldCockpitTurns(entries, {
      expandedFoldKeys: new Set(),
      latestTurnOpen: false,
    });
    const secondRun = foldCockpitTurns(entries, {
      expandedFoldKeys: new Set(),
      latestTurnOpen: false,
    });

    const strippedFirst = firstRun[2] as CockpitAssistantEntry;
    const strippedSecond = secondRun[2] as CockpitAssistantEntry;

    expect(strippedFirst.thinking).toEqual([]);
    expect(strippedFirst.text).toEqual(finalAnswerWithThinking.text);
    expect(finalAnswerWithThinking.thinking).toHaveLength(1);

    expect(strippedFirst).toBe(strippedSecond);
    expect(strippedFirst).not.toBe(finalAnswerWithThinking);
  });

  it("returns prompt, expanded fold row, and the original body in order when expandedFoldKeys contains the key", () => {
    const prompt = createUserEntry("user-1");
    const tool = createToolEntry("tool-1");
    const interimNote = createAssistantEntry("asst-note", {
      text: "In progress...",
    });
    const finalAnswer = createAssistantEntry("asst-final", {
      text: "Done.",
    });

    const entries: CockpitTranscriptEntry[] = [
      prompt,
      tool,
      interimNote,
      finalAnswer,
    ];
    const foldKey = "text-asst-final\0fold";

    const result = foldCockpitTurns(entries, {
      expandedFoldKeys: new Set([foldKey]),
      latestTurnOpen: false,
    });

    expect(result).toHaveLength(5);
    expect(result[0]).toBe(prompt);
    expect(result[1]).toEqual({
      kind: "fold",
      key: foldKey,
      expanded: true,
      steps: 1,
      notes: 1,
    });
    expect(result[2]).toBe(tool);
    expect(result[3]).toBe(interimNote);
    expect(result[4]).toBe(finalAnswer);
  });

  it("reuses a historical fold while the live block previews the last three steps and newest interim message", () => {
    const prompt1 = createUserEntry("user-1");
    const tool1 = createToolEntry("tool-1");
    const answer1 = createAssistantEntry("asst-1", { text: "Answer 1" });

    const prompt2 = {
      ...createUserEntry("user-2"),
      timestamp: "2026-12-03T11:00:00Z",
    };
    const tools = ["first", "second", "third", "fourth"].map((key) =>
      createToolEntry(key),
    );
    const firstNote = createAssistantEntry("note-old");
    const note = createAssistantEntry("note-recent");
    const thinking = createAssistantEntry("thinking", {
      hasText: false,
      thinking: "Plan",
    });
    const answer2 = createAssistantEntry("asst-2", {
      text: "Answer 2",
      isStreaming: true,
    });
    const history = [prompt1, tool1, answer1];
    const liveBody = [
      firstNote,
      tools[0]!,
      tools[1]!,
      note,
      tools[2]!,
      tools[3]!,
      thinking,
      answer2,
    ];
    const entries = [...history, prompt2, ...liveBody];
    const options = {
      expandedFoldKeys: new Set<string>(),
      latestTurnOpen: true,
    };

    const [oldPrompt, fold, oldAnswer, livePrompt, live, final] =
      foldCockpitTurns(entries, options);
    expect(oldPrompt).toBe(prompt1);
    expect(oldAnswer).toBe(answer1);
    expect(livePrompt).toBe(prompt2);
    expect(live).toMatchObject({
      kind: "live",
      expanded: false,
      steps: 4,
      recentSteps: tools.slice(-3),
      note,
      startedAt: prompt2.timestamp,
    });
    expect(final).toBe(answer2);
    expect(fold).toBe(
      foldCockpitTurns(history, { ...options, latestTurnOpen: false })[1],
    );
    const expanded = foldCockpitTurns(entries, {
      ...options,
      expandedFoldKeys: new Set([`user-2${COCKPIT_LIVE_KEY}`]),
    });
    expect(expanded[4]).toMatchObject({ kind: "live", expanded: true });
    expect(expanded.slice(5)).toEqual(liveBody);

    const furtherTool = createToolEntry("after-streamed-answer");
    const after = foldCockpitTurns([...entries, furtherTool], options);
    expect(after[1]).toBe(fold);
    expect(after[4]).toMatchObject({
      key: COCKPIT_LIVE_KEY,
      note: answer2,
      steps: 5,
    });
    expect(after).not.toContain(answer2);
  });

  it.each([
    ["unfinished", undefined],
    ["aborted", true as const],
  ] as const)(
    "folds %s work and retains the most recent text and tool in order",
    (warning, turnAborted) => {
      const prompt = createUserEntry("prompt");
      const note = createAssistantEntry("older-note");
      const step = createToolEntry("older-step");
      const finalNote = createAssistantEntry("last-note");
      const finalStep = { ...createToolEntry("last-step"), turnAborted };
      const notice = createBoundaryEntry("notice");
      const entries = [prompt, note, step, finalNote, finalStep, notice];
      const options = {
        expandedFoldKeys: new Set<string>(),
        latestTurnOpen: false,
      };
      const collapsed = foldCockpitTurns(entries, options);
      expect(collapsed).toEqual([
        prompt,
        {
          kind: "fold",
          key: "last-step\0fold",
          expanded: false,
          steps: 2,
          notes: 2,
          warning,
        },
        finalNote,
        finalStep,
        notice,
      ]);
      const expanded = foldCockpitTurns(entries, {
        ...options,
        expandedFoldKeys: new Set(["last-step\0fold"]),
      });
      expect(expanded.slice(2)).toEqual(entries.slice(1));
    },
  );

  it("keeps an idle approval visible without marking parallel work as waiting", () => {
    const prompt = createUserEntry("prompt");
    const earlier = createToolEntry(
      "earlier",
      "Bash",
      "earlier-call",
      "complete",
    );
    const waiting = createToolEntry("waiting", "Bash", "call-id", "incomplete");
    const parallel = createToolEntry(
      "parallel",
      "Task",
      "parallel-id",
      "pending",
    );
    const olderPrompt = createUserEntry("older-prompt");
    const oldCall = createToolEntry(
      "old-call",
      "Bash",
      "old-call-id",
      "incomplete",
    );
    const oldAnswer = createAssistantEntry("old-answer");
    const history = [olderPrompt, oldCall, oldAnswer];
    const entries = [...history, prompt, earlier, waiting, parallel];
    const options = {
      expandedFoldKeys: new Set<string>(),
      inputRequest: {
        id: "separate-request-uuid",
        sessionId: "session",
        type: "tool-approval" as const,
        prompt: "Allow Bash?",
        toolName: "Bash",
        toolInput: {},
        timestamp: "2026-12-03T11:00:00Z",
      },
    };
    const idle = projectTurns(entries, { ...options, latestTurnOpen: false });
    expect(idle.visibleEntries).toEqual([
      olderPrompt,
      expect.objectContaining({ kind: "fold", steps: 1 }),
      oldAnswer,
      prompt,
      expect.objectContaining({ kind: "fold", steps: 2 }),
      waiting,
    ]);
    expect(idle.visibleEntries[4]).not.toHaveProperty("warning");
    expect([...idle.waitingTools]).toEqual([waiting]);
    const live = projectTurns(entries, { ...options, latestTurnOpen: true });
    expect(live.visibleEntries).toEqual([
      olderPrompt,
      expect.objectContaining({ kind: "fold", steps: 1 }),
      oldAnswer,
      prompt,
      expect.objectContaining({
        kind: "live",
        recentSteps: [earlier, parallel],
      }),
      waiting,
    ]);
  });

  it("keeps boundary entries and AskUserQuestion/ExitPlanMode tools visible and does not count them", () => {
    const prompt = createUserEntry("user-1");
    const hiddenTool = createToolEntry("tool-bash", "Bash");
    const boundary = createBoundaryEntry("boundary-1");
    const askTool = createToolEntry("tool-ask", "AskUserQuestion");
    const exitPlanTool = createToolEntry("tool-exit", "ExitPlanMode");
    const finalAnswer = createAssistantEntry("asst-final", {
      text: "Plan confirmed.",
    });

    const entries: CockpitTranscriptEntry[] = [
      prompt,
      hiddenTool,
      boundary,
      askTool,
      exitPlanTool,
      finalAnswer,
    ];

    const result = foldCockpitTurns(entries, {
      expandedFoldKeys: new Set(),
      latestTurnOpen: false,
    });

    expect(result).toEqual([
      prompt,
      {
        kind: "fold",
        key: "text-asst-final\0fold",
        expanded: false,
        steps: 1,
        notes: 0,
      },
      boundary,
      askTool,
      exitPlanTool,
      finalAnswer,
    ]);
  });

  it("folds a finished turn that a compaction notice follows", () => {
    const prompt = createUserEntry("user-1");
    const tool = createToolEntry("tool-1");
    const finalAnswer = createAssistantEntry("asst-final");
    const compaction = createBoundaryEntry("boundary-1");
    const nextPrompt = createUserEntry("user-2");
    const nextAnswer = createAssistantEntry("asst-next");

    const result = foldCockpitTurns(
      [prompt, tool, finalAnswer, compaction, nextPrompt, nextAnswer],
      { expandedFoldKeys: new Set(), latestTurnOpen: false },
    );

    expect(result).toEqual([
      prompt,
      {
        kind: "fold",
        key: "text-asst-final\0fold",
        expanded: false,
        steps: 1,
        notes: 0,
      },
      finalAnswer,
      compaction,
      nextPrompt,
      nextAnswer,
    ]);
  });

  it("yields no fold row for a turn with nothing to hide", () => {
    const prompt = createUserEntry("user-1");
    const plainFinalAnswer = createAssistantEntry("asst-1", {
      text: "Plain answer with no tools or thinking.",
    });
    const entries: CockpitTranscriptEntry[] = [prompt, plainFinalAnswer];

    const result = foldCockpitTurns(entries, {
      expandedFoldKeys: new Set(),
      latestTurnOpen: false,
    });

    expect(result).toEqual([prompt, plainFinalAnswer]);
    expect(result.some((entry) => entry.kind === "fold")).toBe(false);
  });

  it("folds a leading body without a user prompt, keyed by its final answer", () => {
    const firstTool = createToolEntry("tool-head", "Bash");
    const interimNote = createAssistantEntry("asst-interim", {
      text: "Working through paginated history...",
    });
    const finalAnswer = createAssistantEntry("asst-final", {
      text: "Finished pagination.",
    });

    const entries: CockpitTranscriptEntry[] = [
      firstTool,
      interimNote,
      finalAnswer,
    ];

    const collapsed = projectTurns(entries, {
      expandedFoldKeys: new Set(),
      latestTurnOpen: false,
    });

    expect(collapsed.visibleEntries).toEqual([
      {
        kind: "fold",
        key: "text-asst-final\0fold",
        expanded: false,
        steps: 1,
        notes: 1,
      },
      finalAnswer,
    ]);
    expect(collapsed.firstAnswers).toEqual(new Set([finalAnswer.key]));

    const expanded = projectTurns(entries, {
      expandedFoldKeys: new Set(["text-asst-final\0fold"]),
      latestTurnOpen: false,
    });

    expect(expanded.visibleEntries).toEqual([
      {
        kind: "fold",
        key: "text-asst-final\0fold",
        expanded: true,
        steps: 1,
        notes: 1,
      },
      firstTool,
      interimNote,
      finalAnswer,
    ]);
    expect(expanded.firstAnswers).toEqual(new Set([interimNote.key]));
  });

  it("does not mutate the input array", () => {
    const prompt = createUserEntry("user-1");
    const tool = createToolEntry("tool-1");
    const interimNote = createAssistantEntry("asst-note", { text: "Note" });
    const finalAnswer = createAssistantEntry("asst-final", {
      text: "Done",
      thinking: "Thought",
    });

    const entries: CockpitTranscriptEntry[] = [
      prompt,
      tool,
      interimNote,
      finalAnswer,
    ];
    const snapshot = [...entries];
    Object.freeze(entries);

    expect(() => {
      foldCockpitTurns(entries, {
        expandedFoldKeys: new Set(),
        latestTurnOpen: false,
      });
    }).not.toThrow();

    expect(entries).toEqual(snapshot);
    expect(entries[0]).toBe(prompt);
    expect(entries[1]).toBe(tool);
    expect(entries[2]).toBe(interimNote);
    expect(entries[3]).toBe(finalAnswer);
  });

  it("keeps the fold open when an older page brings the turn's prompt", () => {
    const tool = createToolEntry("tool-1");
    const finalAnswer = createAssistantEntry("asst-final", { text: "Done." });
    const options = {
      expandedFoldKeys: new Set(["text-asst-final\0fold"]),
      latestTurnOpen: false,
    };

    const partial = foldCockpitTurns([tool, finalAnswer], options);
    const prompt = createUserEntry("user-1");
    const complete = foldCockpitTurns([prompt, tool, finalAnswer], options);

    expect(partial[0]).toMatchObject({ kind: "fold", expanded: true });
    expect(complete[1]).toBe(partial[0]);
    expect(complete.slice(2)).toEqual([tool, finalAnswer]);
  });

  it("folds a turn the agent began on its own separately from the answer before it", () => {
    const prompt = createUserEntry("user-1");
    const firstTool = createToolEntry("tool-1");
    const firstAnswer = createAssistantEntry("asst-1", { text: "Started." });
    const wakeTool = {
      ...createToolEntry("tool-2"),
      turnStart: true as const,
    };
    const wakeAnswer = createAssistantEntry("asst-2", { text: "Task done." });

    const result = foldCockpitTurns(
      [prompt, firstTool, firstAnswer, wakeTool, wakeAnswer],
      { expandedFoldKeys: new Set(), latestTurnOpen: false },
    );

    expect(result).toEqual([
      prompt,
      {
        kind: "fold",
        key: "text-asst-1\0fold",
        expanded: false,
        steps: 1,
        notes: 0,
      },
      firstAnswer,
      {
        kind: "fold",
        key: "text-asst-2\0fold",
        expanded: false,
        steps: 1,
        notes: 0,
      },
      wakeAnswer,
    ]);
  });

  it("shows an abort warning even when the last text looks complete", () => {
    const prompt = createUserEntry("user-1");
    const tool = createToolEntry("tool-1");
    const progress = {
      ...createAssistantEntry("asst-progress", { text: "Halfway there." }),
      turnAborted: true as const,
    };

    const result = foldCockpitTurns([prompt, tool, progress], {
      expandedFoldKeys: new Set(),
      latestTurnOpen: false,
    });

    expect(result).toEqual([
      prompt,
      expect.objectContaining({ kind: "fold", warning: "aborted" }),
      tool,
      progress,
    ]);
  });

  it("keeps unchanged fold rows identical across projections", () => {
    const entries = [
      createUserEntry("user-1"),
      createToolEntry("tool-1"),
      createAssistantEntry("asst-final", { text: "Done." }),
    ];
    const options = {
      expandedFoldKeys: new Set<string>(),
      latestTurnOpen: false,
    };

    expect(foldCockpitTurns(entries, options)[1]).toBe(
      foldCockpitTurns(entries, options)[1],
    );
  });

  it("keeps a prior finished answer visible when background work wakes the agent", () => {
    const prompt = createUserEntry("user-1");
    const firstTool = createToolEntry("tool-1");
    const note = createAssistantEntry("asst-1", {
      text: "Waiting for the build.",
    });
    const wakeTool = { ...createToolEntry("tool-2"), turnStart: true as const };

    const entries = [prompt, firstTool, note, wakeTool];
    expect(
      foldCockpitTurns(entries, {
        expandedFoldKeys: new Set(),
        latestTurnOpen: true,
      }),
    ).toEqual([
      prompt,
      expect.objectContaining({ kind: "fold", steps: 1 }),
      note,
      expect.objectContaining({ kind: "live", recentSteps: [wakeTool] }),
    ]);
  });

  it("keeps the live disclosure open when a prepend supplies the prompt and grows the first assistant group", () => {
    const started = createAssistantEntry("partial-assistant");
    const tool = createToolEntry("tool");
    const options = {
      expandedFoldKeys: new Set<string>(),
      latestTurnOpen: true,
    };
    const [partial] = foldCockpitTurns([started, tool], options);
    if (partial?.kind !== "live") throw new Error("Missing live block");
    const prompt = createUserEntry("prompt-from-older-page");
    const merged = {
      ...started,
      key: "assistant-from-older-page",
      thinking: [{ id: "thinking", text: "Plan", status: "complete" as const }],
    };
    const [shownPrompt, full, shownMessage, shownTool] = foldCockpitTurns(
      [prompt, merged, tool],
      { ...options, expandedFoldKeys: new Set([partial.disclosureKey]) },
    );
    expect(full).toMatchObject({
      kind: "live",
      key: partial.key,
      expanded: true,
    });
    expect(shownPrompt).toBe(prompt);
    expect(shownMessage).toBe(merged);
    expect(shownTool).toBe(tool);
  });

  it("starts a new live round compact even while the preceding one was open", () => {
    const first = createUserEntry("first-prompt");
    const second = createUserEntry("second-prompt");
    const options = {
      expandedFoldKeys: new Set([`first-prompt${COCKPIT_LIVE_KEY}`]),
      latestTurnOpen: true,
    };
    const entries = [
      first,
      createToolEntry("first-tool"),
      createAssistantEntry("answer"),
    ];
    expect(foldCockpitTurns(entries, options)[1]).toMatchObject({
      kind: "live",
      expanded: true,
    });
    const withNext = foldCockpitTurns(
      [...entries, second, createToolEntry("next-tool")],
      options,
    );
    expect(withNext.at(-1)).toMatchObject({ kind: "live", expanded: false });
  });

  it("keeps the fold open when an older page merges items into the answer", () => {
    const answer = createAssistantEntry("asst-final", { text: "Done." });
    const tool = createToolEntry("tool-1");
    const options = {
      expandedFoldKeys: new Set(["text-asst-final\0fold"]),
      latestTurnOpen: false,
    };
    // The older page adds earlier thinking to the same group, so the entry's
    // key now comes from that earlier item while its last text stays.
    const grown: CockpitAssistantEntry = {
      ...answer,
      key: "asst-earlier",
      thinking: [{ id: "thinking-earlier", text: "Plan.", status: "complete" }],
    };

    const result = foldCockpitTurns(
      [createUserEntry("user-1"), tool, grown],
      options,
    );

    expect(result[1]).toMatchObject({ kind: "fold", expanded: true });
    expect(result.slice(2)).toEqual([tool, grown]);
  });

  it("folds the steps of a turn the user wrote into while it was working", () => {
    const prompt = createUserEntry("user-1");
    const note = createAssistantEntry("asst-1", { text: "Looking into it." });
    const tool = {
      ...createToolEntry("tool-1"),
      tool: { status: "complete" } as CockpitToolEntry["tool"],
    };
    const next = createUserEntry("user-2", "Are you working on it?");
    const answer = createAssistantEntry("asst-2", { text: "Yes, done now." });

    const result = foldCockpitTurns([prompt, note, tool, next, answer], {
      expandedFoldKeys: new Set(),
      latestTurnOpen: false,
    });

    expect(result).toEqual([
      prompt,
      {
        kind: "fold",
        key: "tool-1\0fold",
        expanded: false,
        steps: 1,
        notes: 1,
      },
      next,
      answer,
    ]);
  });

  it("folds failed, stopped and unfinished steps after steering with an interrupt marker", () => {
    const prompt = createUserEntry("user-1");
    const failed = createToolEntry("failed", "Bash", "failed", "error");
    const stopped = createToolEntry("stopped", "Bash", "stopped", "aborted");
    const unfinished = createToolEntry(
      "unfinished",
      "Bash",
      "unfinished",
      "incomplete",
    );
    const marker = createUserEntry(
      "marker",
      "[Request interrupted by user for tool use]",
    );
    const next = createUserEntry("user-2", "Use the smaller fixture.");
    const entries = [prompt, failed, stopped, unfinished, marker];
    const options = {
      expandedFoldKeys: new Set<string>(),
      latestTurnOpen: false,
    };

    expect(foldCockpitTurns(entries, options)).toEqual([
      prompt,
      expect.objectContaining({ kind: "fold", warning: "aborted" }),
      unfinished,
    ]);
    expect(foldCockpitTurns([...entries, next], options)).toEqual([
      prompt,
      {
        kind: "fold",
        key: "unfinished\0fold",
        expanded: false,
        steps: 3,
        notes: 0,
        failed: 3,
      },
      next,
    ]);
  });
});
