/**
 * A second Cockpit on another machine that this one offers to switch to.
 *
 * The deployment names it in `cockpit-peer.json` next to the built client
 * (written per machine by the release script, like its icons). Without that
 * file there is no peer and no switch button, so a plain install looks as
 * before.
 */
export interface CockpitPeer {
  /** Short machine name shown on the button, e.g. "aihub". */
  label: string;
  /** Absolute address of the other Cockpit. */
  url: string;
  /**
   * The other machine's app icon, as a copy on this server: the page's
   * content policy only loads images from its own origin.
   */
  icon: string | null;
}

export const COCKPIT_PEER_PATH = "/cockpit-peer.json";

const MAX_LABEL_LENGTH = 24;

export interface CockpitPeerConfig {
  peer: CockpitPeer | null;
  selfLabel?: string;
}

function machineLabel(value: unknown): string | undefined {
  const label = typeof value === "string" ? value.trim() : "";
  return label && label.length <= MAX_LABEL_LENGTH ? label : undefined;
}

function webUrl(value: unknown): URL | null {
  if (typeof value !== "string" || value.trim() === "") return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** Accepts only a complete, web-addressed peer; anything else means none. */
export function parseCockpitPeer(
  raw: unknown,
  currentOrigin?: string,
): CockpitPeer | null {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const label = machineLabel(record.label);
  if (!label) return null;
  const url = webUrl(record.url);
  if (!url) return null;
  // A peer pointing back at this very Cockpit would be a button to nowhere.
  if (currentOrigin && url.origin === currentOrigin) return null;
  const icon =
    typeof record.icon === "string" && /^\/(?![/\\])/.test(record.icon)
      ? record.icon
      : null;
  return { label, url: url.href, icon };
}

/** The local name is usable even on an installation without a switch target. */
export function parseCockpitPeerConfig(
  raw: unknown,
  currentOrigin?: string,
): CockpitPeerConfig {
  return {
    peer: parseCockpitPeer(raw, currentOrigin),
    selfLabel: machineLabel(
      typeof raw === "object" && raw !== null
        ? (raw as Record<string, unknown>).selfLabel
        : undefined,
    ),
  };
}
