// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { AgentContextSettings } from "../AgentContextSettings";

const { settings, updateSettings } = vi.hoisted(() => ({
  settings: {
    globalInstructions: "Earlier instructions",
    agentContextHints: {
      latexMathRendering: false,
      cockpitVisualizations: null as boolean | null | undefined,
    },
  },
  updateSettings: vi.fn(async () => ({})),
}));

vi.mock("../../../hooks/useServerSettings", () => ({
  useServerSettings: () => ({
    settings,
    isLoading: false,
    error: null,
    updateSettings,
  }),
}));
vi.mock("../../../i18n", () => ({
  useI18n: () => ({ t: (key: string) => key }),
}));
vi.mock("../SettingsPaneTitleContext", () => ({
  useSettingsPaneTitle: vi.fn(),
}));

const cockpitToggle = () =>
  screen.queryByRole<HTMLInputElement>("checkbox", {
    name: "agentContextCockpitVisualizationsTitle",
  });

afterEach(() => {
  cleanup();
  updateSettings.mockClear();
  settings.agentContextHints.cockpitVisualizations = null;
});

it("saves the Cockpit visualization choice at once and nothing else", () => {
  render(<AgentContextSettings />);
  const toggle = cockpitToggle();
  expect(toggle?.checked).toBe(false);
  if (toggle) fireEvent.click(toggle);
  expect(updateSettings).toHaveBeenCalledExactlyOnceWith({
    agentContextHints: { cockpitVisualizations: true },
  });
});

it("hides the choice while the server does not offer it", () => {
  settings.agentContextHints.cockpitVisualizations = undefined;
  render(<AgentContextSettings />);
  expect(cockpitToggle()).toBeNull();
});
