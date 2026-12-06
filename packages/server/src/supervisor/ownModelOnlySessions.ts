/**
 * Live bridge for the per-session "own model only" switch. Supervisor
 * publishes a lookup over session metadata so Process can check the switch
 * at each delivery boundary without plumbing the metadata service through
 * every process constructor (same pattern as deferredDeliverySettings.ts).
 */
let lookup: (sessionId: string) => boolean = () => false;

export function publishOwnModelOnlyLookup(
  next: (sessionId: string) => boolean,
): void {
  lookup = next;
}

export function isOwnModelOnlySession(sessionId: string): boolean {
  try {
    return lookup(sessionId);
  } catch {
    return false;
  }
}
