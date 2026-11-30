import type { DeviceInfo } from "@yep-anywhere/shared";
import type { fetchJSON as FetchJson } from "./sourceApiFetch";

export function createDevicesApi(fetchJSON: typeof FetchJson) {
  return {
    // Device bridge API
    getDevices: () => fetchJSON<DeviceInfo[]>("/devices"),

    startDevice: (id: string) =>
      fetchJSON<{ ok: boolean }>(`/devices/${encodeURIComponent(id)}/start`, {
        method: "POST",
      }),

    stopDevice: (id: string) =>
      fetchJSON<{ ok: boolean }>(`/devices/${encodeURIComponent(id)}/stop`, {
        method: "POST",
      }),

    downloadDeviceBridge: () =>
      fetchJSON<{
        ok: boolean;
        path?: string;
        binaryPath?: string;
        apkPath?: string;
        error?: string;
      }>("/devices/bridge/download", { method: "POST" }),

    // Legacy aliases (kept while UI naming is still emulator-centric)
    getEmulators: () => fetchJSON<DeviceInfo[]>("/devices"),

    startEmulator: (id: string) =>
      fetchJSON<{ ok: boolean }>(`/devices/${encodeURIComponent(id)}/start`, {
        method: "POST",
      }),

    stopEmulator: (id: string) =>
      fetchJSON<{ ok: boolean }>(`/devices/${encodeURIComponent(id)}/stop`, {
        method: "POST",
      }),

    downloadEmulatorBridge: () =>
      fetchJSON<{
        ok: boolean;
        path?: string;
        binaryPath?: string;
        apkPath?: string;
        error?: string;
      }>("/devices/bridge/download", { method: "POST" }),
  };
}
