import { networkInterfaces } from "node:os";

/**
 * Destinations a firewalled session sandbox may not reach: private, loopback,
 * link-local and reserved IPv4 ranges, plus every address of this host.
 */
const NETWORK_BLOCKED_IPV4_DESTINATIONS = [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/4",
  "240.0.0.0/4",
] as const;

export function blockedIpv4Destinations(): string[] {
  const destinations = new Set<string>(NETWORK_BLOCKED_IPV4_DESTINATIONS);
  for (const addresses of Object.values(networkInterfaces())) {
    for (const address of addresses ?? []) {
      if (address.family === "IPv4") {
        destinations.add(`${address.address}/32`);
      }
    }
  }
  return [...destinations];
}
