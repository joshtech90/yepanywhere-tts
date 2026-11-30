import { useEffect, useRef, useState } from "react";
import { useCurrentSourceRuntime } from "../contexts/SourceRuntimeContext";
import {
  reclaimArtifactPreviewLeases,
  retainArtifactPreviewLease,
} from "../lib/artifactPreviewLeaseCleanup";
import type { ArtifactPreviewLease } from "../lib/managedArtifactViewer";
import { useI18n } from "../i18n";
import styles from "./ArtifactPreview.module.css";

const MAX_INLINE_BYTES = 2 * 1024 * 1024;

async function readInlineHtml(response: Response, signal: AbortSignal) {
  if (
    !response.ok ||
    !response.body ||
    Number(response.headers.get("content-length")) > MAX_INLINE_BYTES
  ) {
    await response.body?.cancel();
    throw new Error("Preview unavailable");
  }
  const reader = response.body.getReader();
  const cancel = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", cancel, { once: true });
  try {
    signal.throwIfAborted();
    const text = new TextDecoder();
    let size = 0;
    let html = "";
    while (true) {
      const { done, value } = await reader.read();
      signal.throwIfAborted();
      if (done) return html + text.decode();
      size += value.byteLength;
      if (size > MAX_INLINE_BYTES) throw new Error("Preview is too large");
      html += text.decode(value, { stream: true });
    }
  } finally {
    signal.removeEventListener("abort", cancel);
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

export function InlineArtifactPreview({
  path,
  title,
  sessionId,
}: {
  path: string;
  title: string;
  sessionId: string;
}) {
  const runtime = useCurrentSourceRuntime();
  const { t } = useI18n();
  const [state, setState] = useState<{ html: string } | "failed" | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const { sourceKey, transport } = runtime;
    const base = `/sessions/${encodeURIComponent(sessionId)}/artifact-previews`;
    void (async () => {
      let release: (() => Promise<void>) | undefined;
      try {
        await reclaimArtifactPreviewLeases(sourceKey, transport);
        if (signal.aborted) return;
        // Admission checks join authority, session sandbox mapping and the
        // current file allow-set. Only the HTML entry is read into the frame.
        const lease = await transport.fetch<
          ArtifactPreviewLease & { inline?: true }
        >(base, {
          method: "POST",
          body: JSON.stringify({ path, inline: true }),
        });
        release = await retainArtifactPreviewLease(
          sourceKey,
          base,
          lease,
          transport,
        );
        if (signal.aborted) return;
        if (lease.inline !== true)
          throw new Error("Inline preview unavailable");
        const url = `${base}/${encodeURIComponent(lease.id)}/file?${new URLSearchParams({ path: lease.entry, download: "true" })}`;
        const init = {
          signal,
          headers: { Range: `bytes=0-${MAX_INLINE_BYTES}` },
        };
        const response = await (transport.fetchStream
          ? transport.fetchStream(url, init)
          : transport.fetchResponse(url, init));
        const html = await readInlineHtml(response, signal);
        if (!signal.aborted) setState({ html });
      } catch {
        if (!signal.aborted) setState("failed");
      } finally {
        void release?.().catch(() => {});
      }
    })();
    return () => controller.abort();
  }, [path, runtime, sessionId]);

  if (state === null || state === "failed") {
    return (
      <div className={styles.status} role="status">
        {t(
          state === "failed"
            ? "cockpitVisualizationUnavailable"
            : "artifactChecking",
        )}
      </div>
    );
  }
  return (
    <InlineArtifactFrame
      html={state.html}
      title={title}
      onFailure={() => setState("failed")}
    />
  );
}

function InlineArtifactFrame({
  html,
  title,
  onFailure,
}: {
  html: string;
  title: string;
  onFailure(): void;
}) {
  const ready = useRef(false);
  useEffect(() => {
    const deadline = setTimeout(() => {
      if (!ready.current) onFailure();
    }, 4000);
    return () => clearTimeout(deadline);
  }, [onFailure]);
  return (
    <iframe
      className={styles.inlineFrame}
      title={title}
      referrerPolicy="no-referrer"
      src={`${import.meta.env.BASE_URL}inline-artifact.html`}
      onLoad={({ currentTarget }) => {
        if (
          currentTarget.contentDocument?.body?.dataset.inlineArtifactReady !==
          "1"
        ) {
          onFailure();
          return;
        }
        ready.current = true;
        currentTarget.contentWindow?.postMessage(
          { type: "yep:inline-artifact", html, title },
          window.location.origin,
        );
      }}
    />
  );
}
