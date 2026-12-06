import { describe, expect, it } from "vitest";
import { cockpitSessionClosing } from "./outcome";

describe("cockpitSessionClosing", () => {
  it("reads only the fixed opening of the last Next step line", () => {
    const read = (text: string) => cockpitSessionClosing(text)?.outcome;
    expect(read("Next step: Nichts, alles läuft.")).toBe("done");
    expect(read("**Next step:** Nothing, deployed.")).toBe("done");
    expect(read("- **Next step:** Abgebrochen, Zugang fehlt.")).toBe("aborted");
    expect(
      read("Next step: Gib mir dein OK.\nOrchestrierung: 100% Claude"),
    ).toBe("needs-you");
    // A quoted earlier line does not decide; the last one does.
    expect(read("Next step: Nichts, alt.\nNext step: Sag mir A oder B.")).toBe(
      "needs-you",
    );
    expect(read("Nichtsdestotrotz fertig.")).toBeUndefined();
    expect(read("Next step:")).toBeUndefined();
    expect(read("Next step: **\nOrchestrierung: 100% Claude")).toBeUndefined();
    expect(cockpitSessionClosing(undefined)).toBeUndefined();
  });
});
