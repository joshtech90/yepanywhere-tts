import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ProviderInfo } from "@yep-anywhere/shared";
import { readCodexSessionMeta } from "../../sessions/codex-rollout-lineage.js";
import type { ResolvedSessionSource } from "../../sessions/provider-resolution.js";

export type ProviderLaunchAccount = NonNullable<
  ProviderInfo["launchAccounts"]
>[number];

/**
 * Model providers the operator defined in Codex's `config.toml`, each an
 * account route (for example a CodexLB key bound to one account) that a new
 * session can start on through `thread/start` `modelProvider`. Codex records
 * it on the thread and keeps every resume on it. Line-based like
 * `filterCodexConfigToml`: the top-level `model_provider`, the
 * `[model_providers.<id>]` headers with bare ids the launch routes accept,
 * and their `name`. Every other table header ends the current provider.
 */
export function parseCodexModelProviders(
  text: string,
): ProviderLaunchAccount[] {
  const providers: ProviderLaunchAccount[] = [];
  let defaultId: string | undefined;
  let current: ProviderLaunchAccount | undefined;
  let topLevel = true;
  for (const line of text.split("\n")) {
    if (/^\s*\[/.test(line)) {
      topLevel = false;
      const id =
        /^\s*\[model_providers\.([A-Za-z0-9_-]{1,64})\]\s*(?:#.*)?$/.exec(
          line,
        )?.[1];
      current = id ? { id, label: id, isDefault: false } : undefined;
      if (current) providers.push(current);
      continue;
    }
    const entry = /^\s*(model_provider|name)\s*=\s*"([^"]*)"/.exec(line);
    if (entry?.[1] === "model_provider" && topLevel) defaultId = entry[2];
    if (entry?.[1] === "name" && current) current.label = entry[2]!;
  }
  for (const provider of providers)
    provider.isDefault = provider.id === defaultId;
  return providers.sort((a, b) => Number(b.isDefault) - Number(a.isDefault));
}

async function readCodexModelProviders(
  env: NodeJS.ProcessEnv,
): Promise<ProviderLaunchAccount[]> {
  const home = env.CODEX_HOME || join(homedir(), ".codex");
  const text = await readFile(join(home, "config.toml"), "utf8").catch(
    () => "",
  );
  return parseCodexModelProviders(text);
}

/** The choice New Session offers: only when the default is one of two. */
export async function readCodexLaunchAccounts(
  env: NodeJS.ProcessEnv,
): Promise<ProviderLaunchAccount[]> {
  const providers = await readCodexModelProviders(env);
  return providers.length > 1 && providers[0]!.isDefault ? providers : [];
}

/**
 * The source thread's account route for a fork. Codex keeps a resumed thread
 * on its recorded provider but starts a fork on the configured default, so
 * the fork names it explicitly when it is still a configured provider.
 */
export async function codexForkModelProvider(
  env: NodeJS.ProcessEnv,
  rolloutPath: string | undefined,
): Promise<string | undefined> {
  if (!rolloutPath) return undefined;
  const [providers, meta] = await Promise.all([
    readCodexModelProviders(env),
    readCodexSessionMeta(rolloutPath).catch(() => undefined),
  ]);
  const provider = meta?.payload.model_provider;
  return providers.some((entry) => entry.id === provider)
    ? provider
    : undefined;
}

/**
 * The configured account a Codex session runs on, by label, from its rollout
 * header. Absent when the operator configured no account choice.
 */
export async function codexSessionAccount(
  resolved: ResolvedSessionSource | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string | undefined> {
  if (resolved?.source.provider !== "codex") return undefined;
  const accounts = await readCodexLaunchAccounts(env);
  if (accounts.length === 0) return undefined;
  const file = await resolved.source.reader
    .getSessionFilePath?.(resolved.nativeSessionId)
    .catch(() => null);
  const meta = file
    ? await readCodexSessionMeta(file).catch(() => undefined)
    : undefined;
  return accounts.find((account) => account.id === meta?.payload.model_provider)
    ?.label;
}
