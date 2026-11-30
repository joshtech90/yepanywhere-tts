// @vitest-environment jsdom

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { LATEX_MATH_RENDERING_CLIENT_CAPABILITY } from "@yep-anywhere/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AgentContextSettings } from "../AgentContextSettings";
import {
  SettingsUndoProvider,
  useSettingsUndoRegistration,
} from "../SettingsUndoContext";

const { state, updateSettings } = vi.hoisted(() => {
  const state = {
    globalInstructions: "",
    agentContextHints: {
      latexMathRendering: false,
      cockpitVisualizations: null as boolean | null,
    },
  };
  return {
    state,
    updateSettings: vi.fn(
      async (patch: {
        globalInstructions?: string;
        agentContextHints: Partial<typeof state.agentContextHints>;
      }) => {
        if ("globalInstructions" in patch)
          state.globalInstructions = patch.globalInstructions ?? "";
        Object.assign(state.agentContextHints, patch.agentContextHints);
        return state;
      },
    ),
  };
});

vi.mock("../../../hooks/useServerSettings", () => ({
  useServerSettings: () => ({
    settings: state,
    isLoading: false,
    error: null,
    updateSettings,
  }),
}));

vi.mock("../../../i18n", () => ({
  useI18n: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock("../SettingsPaneTitleContext", () => ({
  useSettingsPaneTitle: vi.fn(),
}));

function SettingsWithUndo() {
  const { registration, setRegistration } = useSettingsUndoRegistration();
  return (
    <SettingsUndoProvider value={setRegistration}>
      <AgentContextSettings />
      <button
        type="button"
        disabled={!registration?.canUndo}
        onClick={() => void registration?.undo()}
      >
        Undo
      </button>
    </SettingsUndoProvider>
  );
}

describe("AgentContextSettings", () => {
  afterEach(() => {
    cleanup();
    updateSettings.mockClear();
    state.globalInstructions = "";
    state.agentContextHints.latexMathRendering = false;
    state.agentContextHints.cockpitVisualizations = null;
  });

  it("shows the exact LaTeX agent-context block before opt-in", () => {
    render(<AgentContextSettings />);

    const preview = screen
      .getByText("agentContextSuggestedLatexPreviewTitle")
      .closest("[data-settings-info]")
      ?.parentElement?.querySelector("pre");
    expect(preview).not.toBeNull();
    expect(preview?.textContent).toBe(
      `[Client capabilities]\n${LATEX_MATH_RENDERING_CLIENT_CAPABILITY}`,
    );
    expect(
      (
        screen.getByRole("checkbox", {
          name: "agentContextSuggestedLatexTitle",
        }) as HTMLInputElement
      ).checked,
    ).toBe(false);
  });

  it("leaves never-enabled Cockpit visualizations unset when undoing an unrelated edit", async () => {
    render(<SettingsWithUndo />);
    fireEvent.change(
      screen.getByRole("textbox", { name: "agentContextGlobalInstructions" }),
      {
        target: { value: "Keep replies short." },
      },
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() =>
      expect(updateSettings).toHaveBeenCalledWith({
        globalInstructions: undefined,
        agentContextHints: { latexMathRendering: false },
      }),
    );
    expect(
      screen.getByRole<HTMLTextAreaElement>("textbox", {
        name: "agentContextGlobalInstructions",
      }).value,
    ).toBe("");
  });

  it("preserves another tab's opt-out after this pane saves both toggle values", async () => {
    state.agentContextHints.cockpitVisualizations = true;
    const view = render(<SettingsWithUndo />);
    const toggle = screen.getByRole<HTMLInputElement>("checkbox", {
      name: "agentContextCockpitVisualizationsTitle",
    });
    const save = screen.getByRole("button", { name: "providersSave" });
    for (const value of [false, true]) {
      fireEvent.click(toggle);
      fireEvent.click(save);
      await waitFor(() => expect(toggle.disabled).toBe(false));
      expect(state.agentContextHints.cockpitVisualizations).toBe(value);
    }
    state.agentContextHints.cockpitVisualizations = false;
    view.rerender(<SettingsWithUndo />);
    fireEvent.change(
      screen.getByRole("textbox", { name: "agentContextGlobalInstructions" }),
      { target: { value: "Keep replies short." } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Undo" }));
    await waitFor(() => expect(toggle.disabled).toBe(false));
    expect(state.agentContextHints.cockpitVisualizations).toBe(false);
    expect(updateSettings).toHaveBeenCalledTimes(3);
  });

  it("saves a LaTeX edit without writing back displayed instructions", async () => {
    state.globalInstructions = "Earlier instructions";
    render(<AgentContextSettings />);
    fireEvent.click(
      screen.getByRole("checkbox", { name: "agentContextSuggestedLatexTitle" }),
    );
    fireEvent.click(screen.getByRole("button", { name: "providersSave" }));
    await waitFor(() =>
      expect(updateSettings).toHaveBeenCalledWith({
        agentContextHints: { latexMathRendering: true },
      }),
    );
  });
});
