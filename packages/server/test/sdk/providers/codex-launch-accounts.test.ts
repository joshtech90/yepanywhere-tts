import { describe, expect, it } from "vitest";
import { parseCodexLaunchAccounts } from "../../../src/sdk/providers/codex-launch-accounts.js";

describe("parseCodexLaunchAccounts", () => {
  it("offers configured model providers, default first, ignoring subtables", () => {
    const config = [
      'model = "gpt"',
      'model_provider = "codexlb"',
      "",
      '[projects."/tmp"]',
      'trust_level = "trusted"',
      "",
      "[model_providers.codexjoti]",
      'name = "Joti"',
      "[model_providers.codexjoti.auth]",
      'command = "/usr/bin/python3"',
      "",
      "[model_providers.codexlb] # pool",
      'name = "CodexLB"',
      "[mcp_servers.gmail]",
      'name = "not a provider"',
    ].join("\n");
    expect(parseCodexLaunchAccounts(config)).toEqual([
      { id: "codexlb", label: "CodexLB", isDefault: true },
      { id: "codexjoti", label: "Joti", isDefault: false },
    ]);
  });

  it("offers no choice without two providers including the default", () => {
    expect(
      parseCodexLaunchAccounts(
        'model_provider = "codexlb"\n[model_providers.codexlb]\nname = "CodexLB"',
      ),
    ).toEqual([]);
    // The default is a built-in provider, so neither entry is the default.
    expect(
      parseCodexLaunchAccounts("[model_providers.a]\n[model_providers.b]\n"),
    ).toEqual([]);
  });
});
