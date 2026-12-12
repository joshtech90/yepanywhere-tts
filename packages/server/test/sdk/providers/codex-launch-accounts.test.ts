import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  parseCodexModelProviders,
  readCodexLaunchAccounts,
} from "../../../src/sdk/providers/codex-launch-accounts.js";

async function accountsFor(config: string) {
  const home = await mkdtemp(join(tmpdir(), "codex-accounts-"));
  await writeFile(join(home, "config.toml"), config);
  return readCodexLaunchAccounts({ CODEX_HOME: home });
}

describe("Codex launch accounts", () => {
  it("offers configured model providers, default first, ignoring other tables", async () => {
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
      "[[skills]]",
      'name = "not a label"',
      "",
      "[model_providers.codexlb] # pool",
      'name = "CodexLB"',
      "[mcp_servers.gmail]",
      'name = "not a provider"',
    ].join("\n");
    expect(await accountsFor(config)).toEqual([
      { id: "codexlb", label: "CodexLB", isDefault: true },
      { id: "codexjoti", label: "Joti", isDefault: false },
    ]);
  });

  it("offers no choice without two providers including the default", async () => {
    expect(
      await accountsFor(
        'model_provider = "codexlb"\n[model_providers.codexlb]\nname = "CodexLB"',
      ),
    ).toEqual([]);
    // A built-in default: a fork still finds both configured providers.
    const builtIn = "[model_providers.a]\n[model_providers.b]\n";
    expect(await accountsFor(builtIn)).toEqual([]);
    expect(parseCodexModelProviders(builtIn).map((p) => p.id)).toEqual([
      "a",
      "b",
    ]);
  });
});
