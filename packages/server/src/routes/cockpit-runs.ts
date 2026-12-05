/**
 * Background runs for the Cockpit's "Jetzt" overview.
 *
 * Long jobs outside YA (unattended agent runs, production services) report
 * their state to a JSON file that the host's own tooling writes. The server
 * only reads and validates it; it starts, stops and probes nothing. Without
 * `YEP_COCKPIT_RUNS_FILE` the overview simply has no runs block. Limited
 * users never reach it: the route policy is default-deny and this path is not
 * listed there.
 */
import { Hono } from "hono";
import { readFile, stat } from "node:fs/promises";
import { createDirectoryBrowseRoutes } from "./directory-browse.js";

export const COCKPIT_RUN_STATES = [
  "running",
  "stuck",
  "finished",
  "failed",
  "paused",
] as const;
export type CockpitRunState = (typeof COCKPIT_RUN_STATES)[number];

export interface CockpitRun {
  id: string;
  title: string;
  state: CockpitRunState;
  /** When the current state began (start, or the end of a finished run). */
  since?: string;
  /** The run's last sign of life, such as a log write. */
  lastSignAt?: string;
  detail?: string;
}

export type CockpitRunsResponse =
  | { configured: false }
  | {
      configured: true;
      /** When the writer last refreshed the file; null when unreadable. */
      updatedAt: string | null;
      runs: CockpitRun[];
    };

const MAX_FILE_BYTES = 256 * 1024;
const MAX_RUNS = 50;
const MAX_TEXT = 200;

function text(value: unknown, max = MAX_TEXT): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.replace(/\s+/g, " ").trim();
  if (!trimmed) return undefined;
  return trimmed.length > max ? `${trimmed.slice(0, max - 1)}…` : trimmed;
}

function isoTime(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? undefined : new Date(parsed).toISOString();
}

function parseRun(value: unknown): CockpitRun | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const id = text(record.id);
  const title = text(record.title);
  const state = COCKPIT_RUN_STATES.find((known) => known === record.state);
  if (!id || !title || !state) return null;
  const since = isoTime(record.since);
  const lastSignAt = isoTime(record.lastSignAt);
  const detail = text(record.detail);
  return {
    id,
    title,
    state,
    ...(since ? { since } : {}),
    ...(lastSignAt ? { lastSignAt } : {}),
    ...(detail ? { detail } : {}),
  };
}

export function parseCockpitRuns(raw: string): {
  updatedAt: string | null;
  runs: CockpitRun[];
} {
  const data: unknown = JSON.parse(raw);
  if (!data || typeof data !== "object") return { updatedAt: null, runs: [] };
  const record = data as Record<string, unknown>;
  const runs = Array.isArray(record.runs)
    ? record.runs
        .slice(0, MAX_RUNS)
        .map(parseRun)
        .filter((run): run is CockpitRun => run !== null)
    : [];
  return { updatedAt: isoTime(record.updatedAt) ?? null, runs };
}

export async function readCockpitRuns(
  filePath: string | undefined,
): Promise<CockpitRunsResponse> {
  if (!filePath) return { configured: false };
  try {
    const info = await stat(filePath);
    if (!info.isFile() || info.size > MAX_FILE_BYTES) {
      return { configured: true, updatedAt: null, runs: [] };
    }
    return {
      configured: true,
      ...parseCockpitRuns(await readFile(filePath, "utf8")),
    };
  } catch {
    // A missing or half-written file is an unknown state, not an error page.
    return { configured: true, updatedAt: null, runs: [] };
  }
}

/** Host-side helpers only the Cockpit uses, mounted under `/api`. */
export function createCockpitHostRoutes(
  env: NodeJS.ProcessEnv = process.env,
): Hono {
  const routes = new Hono();
  // Server-host folder listing for the Cockpit's folder picker.
  routes.route("/directories", createDirectoryBrowseRoutes());
  routes.get("/cockpit/runs", async (c) =>
    c.json(await readCockpitRuns(env.YEP_COCKPIT_RUNS_FILE)),
  );
  return routes;
}
