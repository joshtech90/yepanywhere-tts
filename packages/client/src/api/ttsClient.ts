import type { fetchJSON as FetchJson } from "./sourceApiFetch";

export function createTtsApi(fetchJSON: typeof FetchJson) {
  return {
    // Text-to-speech (read aloud). Audio is returned as base64 so it travels
    // through the same (possibly encrypted relay) JSON channel as everything else.
    ttsStatus: () =>
      fetchJSON<{ enabled: boolean; error?: string }>("/tts/status"),
    // Split a message into ordered chunks for fast-start playback.
    ttsPlan: (text: string) =>
      fetchJSON<{ chunks: string[] }>("/tts/plan", {
        method: "POST",
        body: JSON.stringify({ text }),
      }),
    ttsSynthesize: (text: string, preCleaned = false) =>
      fetchJSON<{ audioBase64: string; mimeType?: string }>("/tts/synthesize", {
        method: "POST",
        body: JSON.stringify({ text, format: "base64", preCleaned }),
      }),
  };
}
