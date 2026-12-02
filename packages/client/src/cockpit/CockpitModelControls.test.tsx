import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { I18nProvider } from "../i18n";
import { UI_KEYS } from "../lib/storageKeys";
import type { SessionMetadata } from "../types";
import { CockpitModelControls } from "./CockpitModelControls";

const mocks = vi.hoisted(() => ({
  models: [
    {
      id: "claude-opus-5-5",
      name: "Opus 5.5",
      supportedEffortLevels: ["low", "high"],
    },
    {
      id: "gemini-3.1-pro",
      name: "Gemini 3.1 Pro",
      supportedEffortLevels: ["low", "high"],
    },
    {
      id: "gpt-5.6-sol",
      name: "GPT-5.6 Sol",
      supportedEffortLevels: ["low", "high"],
    },
  ],
  setThinkingMode: vi.fn(),
  setEffortLevel: vi.fn(),
}));

vi.mock("../hooks/useModelSettings", () => ({
  useModelSettings: () => ({
    effortLevel: "high",
    thinkingMode: "on",
    setEffortLevel: mocks.setEffortLevel,
    setThinkingMode: mocks.setThinkingMode,
  }),
}));
vi.mock("../hooks/useProviders", () => ({
  useProviders: () => ({
    providers: [
      { name: "claude", displayName: "Claude", models: mocks.models },
    ],
  }),
}));
vi.mock("../hooks/useServerSettings", () => ({
  useServerSettings: () => ({ settings: null }),
}));

afterEach(cleanup);
beforeEach(() => {
  localStorage.setItem(UI_KEYS.locale, "en");
  vi.clearAllMocks();
});

describe("Cockpit session model picker", () => {
  it("groups available models, marks the choice and saves only on Apply", () => {
    const setSessionModel = vi.fn();
    render(
      <I18nProvider>
        <CockpitModelControls
          actualSessionId="s"
          projectId="p"
          reconnectStream={vi.fn()}
          session={
            { provider: "claude", model: "claude-opus-5-5" } as SessionMetadata
          }
          setSessionModel={setSessionModel}
          setStatus={vi.fn()}
          status={{ owner: "none" }}
        />
      </I18nProvider>,
    );

    const trigger = screen.getByRole("button", { name: "Model and thinking" });
    fireEvent.click(trigger);
    const dialog = within(
      screen.getByRole("dialog", { name: "Model and thinking" }),
    );
    expect(dialog.getByText("Opus 5.5 · High")).toBeTruthy();

    const claude = within(dialog.getByRole("region", { name: "Claude" }));
    const current = claude.getByRole("button", {
      name: "Opus 5.5",
      pressed: true,
    });
    expect(current.querySelector("svg")).not.toBeNull();
    expect(dialog.getByRole("region", { name: "Gemini" })).toBeTruthy();
    const gpt = within(dialog.getByRole("region", { name: "GPT" }));
    const next = gpt.getByRole("button", {
      name: "GPT-5.6 Sol",
      pressed: false,
    });

    const effort = within(dialog.getByRole("radiogroup", { name: "Effort" }));
    expect(
      effort.getByRole("radio", { name: "High", checked: true }),
    ).toBeTruthy();
    fireEvent.click(next);
    fireEvent.click(effort.getByRole("radio", { name: "Low" }));
    expect(next.getAttribute("aria-pressed")).toBe("true");
    expect(current.getAttribute("aria-pressed")).toBe("false");
    expect(next.querySelector("svg")).not.toBeNull();
    expect(setSessionModel).not.toHaveBeenCalled();
    expect(mocks.setEffortLevel).not.toHaveBeenCalled();

    fireEvent.click(dialog.getByRole("button", { name: "Apply" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(setSessionModel).toHaveBeenCalledWith("gpt-5.6-sol");
    expect(mocks.setEffortLevel).toHaveBeenCalledWith("low");
    expect(mocks.setThinkingMode).toHaveBeenCalledWith("on");
  });
});
