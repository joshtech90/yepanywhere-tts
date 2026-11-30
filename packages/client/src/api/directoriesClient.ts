import type { fetchJSON as FetchJson } from "./sourceApiFetch";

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
  };
}
