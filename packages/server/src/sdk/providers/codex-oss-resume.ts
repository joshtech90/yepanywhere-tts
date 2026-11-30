import { realpath } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { fromUrlProjectId, parseNativeSessionId } from "@yep-anywhere/shared";
import { codexGatewayProviderKey } from "../../sessions/codex-rollout-lineage.js";
import { readFirstLine } from "../../utils/jsonl.js";
import { assertProviderForkSource, type StartSessionOptions } from "./types.js";

export async function validateCodexOssResumeSource(
  options: StartSessionOptions,
): Promise<string | undefined> {
  const source = options.nativeResumeSource;
  if (source) {
    if (
      !options.resumeSessionId ||
      !source.filePath ||
      options.executor ||
      options.sessionSandbox
    )
      throw new Error(
        "Codex OSS scoped continuation requires its local native source",
      );
    assertProviderForkSource(
      {
        nativeSessionId: parseNativeSessionId(options.resumeSessionId),
        nativeSource: source,
      },
      "codex-oss",
    );
    // UUIDs select thread/resume directly in pinned Codex. A name can miss
    // lookup and fall back to thread/start; it cannot address a scoped owner.
    if (
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
        options.resumeSessionId,
      )
    )
      throw new Error("Codex OSS scoped continuation requires a native UUID");
    const home =
      process.env.CODEX_HOME ||
      join(
        process.platform === "win32" ? userInfo().homedir : homedir(),
        ".codex",
      );
    if (!isAbsolute(home))
      throw new Error(
        "Codex OSS scoped continuation requires an absolute native home",
      );
    const scope = await realpath(join(home, "sessions"));
    const file = await realpath(source.filePath);
    const path = relative(scope, file);
    if (
      scope !== source.native.storageScope ||
      !path ||
      path === ".." ||
      path.startsWith(".." + sep) ||
      isAbsolute(path)
    )
      throw new Error(
        "Codex OSS continuation is outside the launch session store",
      );
    const line = await readFirstLine(file, 1024 * 1024);
    const header = line ? JSON.parse(line) : null;
    if (
      header?.type !== "session_meta" ||
      header.payload?.id !== source.native.id ||
      typeof header.payload.cwd !== "string" ||
      !isAbsolute(header.payload.cwd) ||
      (await realpath(header.payload.cwd)) !==
        (await realpath(fromUrlProjectId(source.projectId)))
    )
      throw new Error(
        "Codex OSS continuation header does not match its native source",
      );
    return codexGatewayProviderKey(header.payload.model_provider);
  }
  return undefined;
}

export async function codexOssResumeBinding(options: StartSessionOptions) {
  const rolloutKey = await validateCodexOssResumeSource(options);
  if (
    options.nativeResumeSource &&
    options.gatewayProviderKey !== undefined &&
    rolloutKey !== options.gatewayProviderKey
  ) {
    throw new Error(
      "CodexOSS gateway binding does not match its native rollout",
    );
  }
  return {
    gatewayProviderKey: rolloutKey ?? options.gatewayProviderKey,
    gatewayServiceId: options.gatewayServiceId,
  };
}
