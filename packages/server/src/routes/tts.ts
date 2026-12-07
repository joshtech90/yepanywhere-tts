import { Hono } from "hono";
import { getLogger } from "../logging/logger.js";
import { principalFor } from "../auth/limitedLaunchPolicy.js";
import type { TtsService } from "../services/TtsService.js";

const logger = getLogger();

interface TtsDeps {
  ttsService: TtsService;
}

/**
 * Text-to-speech routes. Mounted at /api/tts.
 *
 * Separate from /api/speech (which is speech-to-text / transcription).
 */
export function createTtsRoutes(deps: TtsDeps): Hono {
  const routes = new Hono();
  const { ttsService } = deps;

  routes.get("/status", (c) => {
    const status = ttsService.getStatus();
    return c.json(
      principalFor(c).kind === "limited"
        ? { enabled: status.enabled, backend: status.backend }
        : status,
    );
  });

  // Plan endpoint: returns the ordered chunk texts for a message. The client
  // requests /synthesize for each chunk (with preCleaned=true), playing the
  // first as soon as it arrives — fast-start, like PocketClaude.
  routes.post("/plan", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    const obj =
      body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const text = obj.text;
    if (typeof text !== "string" || text.trim().length === 0) {
      return c.json({ error: "text is required" }, 400);
    }
    return c.json({ chunks: ttsService.planChunks(text) });
  });

  routes.post("/synthesize", async (c) => {
    let body: unknown;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "Invalid JSON body" }, 400);
    }
    const obj =
      body && typeof body === "object" ? (body as Record<string, unknown>) : {};
    const text = obj.text;
    const wantsBase64 = obj.format === "base64";
    const preCleaned = obj.preCleaned === true;
    if (typeof text !== "string" || text.trim().length === 0) {
      return c.json({ error: "text is required" }, 400);
    }

    try {
      const { audio, mimeType } = await ttsService.synthesizeAudio(
        text,
        preCleaned,
      );
      // base64 JSON variant: survives the encrypted relay channel used by
      // remote (phone) clients, which only carries JSON.
      if (wantsBase64) {
        return c.json({ audioBase64: audio.toString("base64"), mimeType });
      }
      const bytes = new Uint8Array(audio.byteLength);
      bytes.set(audio);
      return new Response(bytes, {
        status: 200,
        headers: {
          "Content-Type": mimeType,
          "Content-Length": audio.length.toString(),
          "Cache-Control": "private, max-age=3600",
        },
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      logger.error({ component: "tts", err: message }, "TTS synthesis failed");
      return c.json(
        {
          error:
            principalFor(c).kind === "limited"
              ? "TTS synthesis failed"
              : message,
        },
        500,
      );
    }
  });

  return routes;
}
