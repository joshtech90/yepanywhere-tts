import { encodeVersionedServerCapabilities } from "@yep-anywhere/shared";
import { getLogger } from "../logging/logger.js";

/**
 * Capability IDs are only safe when the server's own version is right. A source
 * checkout without upstream's tags describes itself as an old release, so
 * baseline capabilities stop being version-implied and retired ones have no ID
 * to send. Falling back to names keeps /api/version answering instead of leaving
 * every client without capabilities or speech backends.
 */
export function advertiseServerCapabilities(
  useIdEncoding: boolean,
  capabilities: string[],
  current: string,
  deniedCapabilities: readonly string[],
) {
  if (useIdEncoding) {
    try {
      return encodeVersionedServerCapabilities(
        capabilities,
        current,
        deniedCapabilities,
      );
    } catch (error) {
      getLogger().warn(
        { err: error, version: current },
        "[API] Advertising capabilities by name: ID encoding failed",
      );
    }
  }
  return {
    capabilities,
    deniedCapabilityBits: encodeVersionedServerCapabilities(
      [],
      current,
      deniedCapabilities,
    ).deniedCapabilityBits,
  };
}
