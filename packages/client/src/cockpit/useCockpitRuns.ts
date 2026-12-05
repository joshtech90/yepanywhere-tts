import { useEffect, useState } from "react";
import { api } from "../api/client";
import type { CockpitRunsResponse } from "../api/directoriesClient";

/** The runs file changes every minute at most; reading it more often is waste. */
export const COCKPIT_RUNS_REFRESH_MS = 60_000;

/**
 * Background runs for the "Jetzt" view, refreshed while the view is mounted
 * and the page is visible. A server without the route or without a runs file
 * reports no runs block; a failed read keeps the last answer.
 */
export function useCockpitRuns(): CockpitRunsResponse | null {
  const [runs, setRuns] = useState<CockpitRunsResponse | null>(null);
  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loading = false;
    const schedule = () => {
      if (stopped || document.visibilityState === "hidden") return;
      timer = setTimeout(load, COCKPIT_RUNS_REFRESH_MS);
    };
    async function load() {
      timer = undefined;
      loading = true;
      try {
        const next = await api.cockpitRuns();
        if (!stopped) setRuns(next);
      } catch (error) {
        const status = (error as { status?: number } | null)?.status;
        if (!stopped && status === 404) setRuns({ configured: false });
      }
      loading = false;
      schedule();
    }
    const onVisibility = () => {
      if (document.visibilityState !== "visible" || timer !== undefined) return;
      if (loading) return;
      void load();
    };
    void load();
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, []);
  return runs;
}
