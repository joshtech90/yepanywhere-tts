const PROJECT_SCANNER_CACHE_FILE = "project-scanner-cache.json";

/** A top-level `indexes/` name the pre-SQLite JSON writer could have used. */
export function isLegacyScopeFileName(name: string): boolean {
  return name.endsWith(".json") && name !== PROJECT_SCANNER_CACHE_FILE;
}

/** `<scope>.json.tmp-<pid>-<time>-<random>` left by an interrupted write. */
export function isLegacyScopeTempFileName(name: string): boolean {
  const marker = name.lastIndexOf(".json.tmp-");
  return (
    marker > 0 && isLegacyScopeFileName(name.slice(0, marker + ".json".length))
  );
}

/** `<scope>.json.lock` directory left by a crashed writer. */
export function isLegacyScopeLockName(name: string): boolean {
  return (
    name.endsWith(".json.lock") &&
    isLegacyScopeFileName(name.slice(0, -".lock".length))
  );
}

export function isLegacySummaryScope(content: Buffer): boolean {
  let parsed: unknown;
  try {
    parsed = JSON.parse(content.toString("utf-8"));
  } catch {
    return false;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed))
    return false;
  const scope = parsed as Record<string, unknown>;
  return (
    typeof scope.version === "number" &&
    typeof scope.projectId === "string" &&
    typeof scope.sessions === "object" &&
    scope.sessions !== null &&
    !Array.isArray(scope.sessions)
  );
}
