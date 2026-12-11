import { useEffect, useState } from "react";
import { useI18n } from "../i18n";
import styles from "./CockpitHostSwitch.module.css";
import {
  COCKPIT_PEER_PATH,
  parseCockpitPeerConfig,
  type CockpitPeer,
  type CockpitPeerConfig,
} from "./core/peer";

// One answer per page load once the server has given one. A request that
// never reached the server (offline, proxy error) is retried on reconnect.
let peerRequest: Promise<CockpitPeerConfig | null> | null = null;

/**
 * The last answer is kept on the device: when this machine is down, the
 * cached page and the service worker's offline page still offer the other
 * one instead of leaving only a retry.
 */
const PEER_STORAGE_KEY = "yep-cockpit-peer";

function rememberPeer(raw: unknown): void {
  try {
    if (raw === null) localStorage.removeItem(PEER_STORAGE_KEY);
    else localStorage.setItem(PEER_STORAGE_KEY, JSON.stringify(raw));
  } catch {
    // Private mode or full storage: the switch only lacks the offline copy.
  }
}

function rememberedPeer(): CockpitPeerConfig | null {
  try {
    const raw = localStorage.getItem(PEER_STORAGE_KEY);
    return raw
      ? parseCockpitPeerConfig(JSON.parse(raw), window.location.origin)
      : null;
  } catch {
    return null;
  }
}

function loadCockpitPeer(): Promise<CockpitPeerConfig | null> {
  if (!peerRequest) {
    peerRequest =
      typeof fetch === "function"
        ? fetch(COCKPIT_PEER_PATH, { cache: "no-cache" })
            .then((response) => {
              if (response.status >= 500) {
                throw new Error("Peer discovery unavailable");
              }
              // A missing file answers with 404 or the app page (no JSON). A
              // body cut off by the network rejects and keeps the stored copy.
              return response.ok ? response.text() : null;
            })
            .then((text) => {
              let raw: unknown = null;
              try {
                raw = text === null ? null : JSON.parse(text);
              } catch {
                // The app page instead of the file: no peer.
              }
              const config = parseCockpitPeerConfig(
                raw,
                window.location.origin,
              );
              rememberPeer(config.peer ? raw : null);
              return config;
            })
            .catch(() => {
              peerRequest = null;
              return rememberedPeer();
            })
        : Promise.resolve(null);
  }
  return peerRequest;
}

/** Test seam: forget the cached answer so the next render asks again. */
export function forgetCockpitPeer(): void {
  peerRequest = null;
}

export function useCockpitPeerConfig(): CockpitPeerConfig | null {
  // The stored copy shows at once; a request to a sleeping machine may hang.
  const [config, setConfig] = useState(rememberedPeer);
  useEffect(() => {
    let active = true;
    const load = () => {
      void loadCockpitPeer().then((value) => {
        if (active) setConfig(value);
      });
    };
    const loadWhenVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    load();
    window.addEventListener("online", load);
    document.addEventListener("visibilitychange", loadWhenVisible);
    return () => {
      active = false;
      window.removeEventListener("online", load);
      document.removeEventListener("visibilitychange", loadWhenVisible);
    };
  }, []);
  return config;
}

function SwitchIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 8.5h13.5M15 5l3.5 3.5L15 12M19 15.5H5.5M9 12l-3.5 3.5L9 19" />
    </svg>
  );
}

interface CockpitHostSwitchProps {
  peer: CockpitPeer;
  /** "full" names the machine; "compact" is a square icon for phones. */
  variant: "full" | "compact";
}

/** Opens the Cockpit on the other machine in this window. */
export function CockpitHostSwitch({ peer, variant }: CockpitHostSwitchProps) {
  const { t } = useI18n();
  const [iconFailed, setIconFailed] = useState(false);
  const label = t("cockpitSwitchHost", { host: peer.label });
  return (
    <a
      aria-label={label}
      className={styles.hostSwitch}
      data-variant={variant}
      href={peer.url}
      title={label}
    >
      {iconFailed || !peer.icon ? (
        <span className={styles.fallbackIcon}>
          <SwitchIcon />
        </span>
      ) : (
        <img
          alt=""
          className={styles.peerIcon}
          draggable={false}
          onError={() => setIconFailed(true)}
          src={peer.icon}
        />
      )}
      {variant === "full" && (
        <span aria-hidden="true" className={styles.hostLabel}>
          {peer.label}
        </span>
      )}
      {/* On the bare icon the arrows sit as a badge on its corner. */}
      {(variant === "full" || peer.icon) && !iconFailed && (
        <span className={styles.switchMark}>
          <SwitchIcon />
        </span>
      )}
    </a>
  );
}
