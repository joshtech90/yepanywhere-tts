import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CockpitChoiceChip } from "./CockpitChoiceChip";

afterEach(cleanup);

describe("CockpitChoiceChip", () => {
  it("changes only when a different choice is picked", () => {
    // Re-picking the current provider would reload its saved defaults and
    // silently replace the model and effort chosen in the form.
    const onChange = vi.fn();
    render(
      <CockpitChoiceChip
        label="Provider"
        onChange={onChange}
        options={[
          { value: "claude", label: "Claude" },
          { value: "codex", label: "Codex" },
        ]}
        value="claude"
      />,
    );
    const chip = screen.getByRole("button", { name: "Provider: Claude" });

    fireEvent.click(chip);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Claude" }));
    expect(onChange).not.toHaveBeenCalled();

    fireEvent.click(chip);
    fireEvent.click(screen.getByRole("menuitemradio", { name: "Codex" }));
    expect(onChange).toHaveBeenCalledWith("codex");
  });
});
