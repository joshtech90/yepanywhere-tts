import type { fetchJSON as FetchJson } from "./sourceApiFetch";

export type CockpitRunState =
  | "running"
  | "stuck"
  | "finished"
  | "failed"
  | "paused";

export interface CockpitRun {
  id: string;
  title: string;
  state: CockpitRunState;
  since?: string;
  lastSignAt?: string;
  detail?: string;
}

export type CockpitRunsResponse =
  | { configured: false }
  | { configured: true; updatedAt: string | null; runs: CockpitRun[] };

export function createDirectoriesApi(fetchJSON: typeof FetchJson) {
  return {
    /** Subfolders of a folder on the server host, for the Cockpit's picker. */
    browseDirectories: (path?: string) =>
      fetchJSON<{
        path: string;
        parent: string | null;
        home: string;
        entries: Array<{ name: string; path: string }>;
        truncated: boolean;
      }>(`/directories${path ? `?path=${encodeURIComponent(path)}` : ""}`),
    /** Background runs the host's tooling reports, for the "Jetzt" view. */
    cockpitRuns: () => fetchJSON<CockpitRunsResponse>("/cockpit/runs"),
  };
}
