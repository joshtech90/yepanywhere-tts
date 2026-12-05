import { Hono } from "hono";
import { restartWouldInterrupt } from "../server-provider-shutdown.js";
import type { Supervisor } from "../supervisor/Supervisor.js";

export const health = new Hono();

health.get("/", (c) => {
  return c.json({ status: "ok", timestamp: new Date().toISOString() });
});

interface ActivityProcess {
  state: { type: string };
  isTerminated?: boolean;
}

interface ActivitySource<P extends ActivityProcess> {
  getAllProcesses(): ReadonlyArray<P>;
}

/**
 * How many live sessions a server restart would interrupt right now.
 *
 * `busy` uses the shutdown path's own release test, so a session that is
 * quiet on the surface but still owns provider background work (background
 * shells, subagents, session crons) blocks a restart like a running turn.
 */
export function countBusyProcesses<P extends ActivityProcess>(
  source: ActivitySource<P>,
  interruptedByRestart: (process: P) => boolean,
): {
  inTurn: number;
  waitingInput: number;
  background: number;
  busy: number;
} {
  let inTurn = 0;
  let waitingInput = 0;
  let busy = 0;
  for (const process of source.getAllProcesses()) {
    if (process.isTerminated) continue;
    if (process.state.type === "in-turn") inTurn += 1;
    else if (process.state.type === "waiting-input") waitingInput += 1;
    else if (!interruptedByRestart(process)) continue;
    busy += 1;
  }
  return {
    inTurn,
    waitingInput,
    background: busy - inTurn - waitingInput,
    busy,
  };
}

/** `/health/activity` for the rebuild watchers on each host. */
export function countRestartActivity(supervisor: Supervisor) {
  return countBusyProcesses(supervisor, restartWouldInterrupt);
}
