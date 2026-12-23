import { type MouseEvent, memo, useMemo, useRef } from "react";
import {
  buildProjectFileViewerHref,
  parseLocalResourceHref,
} from "@yep-anywhere/shared";
import {
  LocalMediaModal,
  useLocalResourceClick,
} from "../components/LocalMediaModal";
import { useLocalMediaInlinePreviews } from "../components/localMediaInlinePreviews";
import { InnerHtml } from "../components/ui/InnerHtml";
import { SessionMetadataProvider } from "../contexts/SessionMetadataContext";
import {
  codeFenceRootClass,
  useCodeFenceRenderers,
} from "../hooks/useCodeFenceRenderers";
import { CockpitVisualization } from "./CockpitVisualization";
import styles from "./CockpitVisualization.module.css";

type MarkdownPart =
  | { kind: "html"; html: string }
  | {
      kind: "visualization";
      path: string;
      title: string;
      href: string;
      html: string;
    };

function visualizationAt(node: ChildNode): MarkdownPart | undefined {
  if (!(node instanceof HTMLParagraphElement) || node.childNodes.length !== 1)
    return;
  const link = node.firstChild;
  if (
    !(link instanceof HTMLAnchorElement) ||
    link.dataset.yaVisualization !== "true" ||
    link.dataset.yaResource !== "local-file"
  )
    return;
  const path = link.dataset.yaPath;
  const href = link.getAttribute("href");
  if (
    !path ||
    !href ||
    (!path.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(path)) ||
    path.startsWith("//") ||
    /\p{C}/u.test(path) ||
    !/\.html?$/i.test(path)
  )
    return;
  return {
    kind: "visualization",
    path,
    href,
    title: link.textContent?.trim() || path,
    html: node.outerHTML,
  };
}

type CockpitMarkdownProps = {
  html: string;
  className?: string;
  basePath?: string;
  projectId?: string;
  sessionId?: string;
  onVisualizationToggle: () => void;
  visualizationsEnabled: boolean;
};

/** Reply images are read in the session's file scope, so the body sits
 * inside the session metadata it needs. */
export const CockpitMarkdown = memo(function CockpitMarkdown(
  props: CockpitMarkdownProps,
) {
  return (
    <SessionMetadataProvider
      projectId={props.projectId ?? ""}
      projectPath={null}
      sessionId={props.sessionId ?? ""}
    >
      <CockpitMarkdownBody {...props} />
    </SessionMetadataProvider>
  );
});

function CockpitMarkdownBody({
  html,
  className,
  basePath = "",
  projectId,
  sessionId,
  onVisualizationToggle,
  visualizationsEnabled,
}: CockpitMarkdownProps) {
  const parts = useMemo((): MarkdownPart[] => {
    const template = document.createElement("template");
    template.innerHTML = html;
    for (const link of template.content.querySelectorAll(
      'a[data-ya-resource="project-file"], a[data-ya-resource="local-file"]',
    )) {
      let href = link.getAttribute("href") ?? "";
      if (link.getAttribute("data-ya-resource") === "local-file" && projectId) {
        const resource = parseLocalResourceHref(href);
        if (
          resource?.kind !== "local-file" ||
          resource.path !== link.getAttribute("data-ya-path") ||
          !href.startsWith("/api/local-file?")
        ) {
          link.removeAttribute("data-ya-visualization");
        }
        if (resource?.kind === "local-file") {
          href = buildProjectFileViewerHref({
            projectId,
            filePath: resource.path,
            lineNumber: resource.lineNumber,
            columnNumber: resource.columnNumber,
          });
        }
      }
      if (href.startsWith("/projects/")) href = `${basePath}${href}`;
      link.setAttribute("href", href);
      link.setAttribute("target", "_blank");
      link.setAttribute("rel", "noopener noreferrer");
    }
    if (
      !visualizationsEnabled ||
      !projectId ||
      !sessionId ||
      !template.content.querySelector("[data-ya-visualization]")
    ) {
      return [{ kind: "html", html: template.innerHTML }];
    }
    const parts: MarkdownPart[] = [];
    const fragment = document.createElement("template");
    for (const node of Array.from(template.content.childNodes)) {
      const visualization = visualizationAt(node);
      if (visualization) {
        if (fragment.innerHTML.trim())
          parts.push({ kind: "html", html: fragment.innerHTML });
        fragment.content.replaceChildren();
        parts.push(visualization);
      } else {
        fragment.content.append(node);
      }
    }
    if (fragment.innerHTML.trim())
      parts.push({ kind: "html", html: fragment.innerHTML });
    return parts;
  }, [html, basePath, projectId, sessionId, visualizationsEnabled]);
  // Code blocks get the same copy control, language label and Mermaid
  // rendering as the classic transcript (Joscha 03.12.2026). The root stays
  // one element across both shapes, since the hook binds to it once.
  const rootRef = useRef<HTMLDivElement>(null);
  const diagramViewer = useCodeFenceRenderers(rootRef);
  // Images a reply links show right away at chat width, and a tap opens them
  // large (Joscha 03.12.2026). Other links keep their Cockpit behavior.
  useLocalMediaInlinePreviews(rootRef, undefined, undefined, {
    imagesExpanded: true,
  });
  const { modal, closeModal, handleClick } = useLocalResourceClick();
  const handleMediaClick = (event: MouseEvent<HTMLDivElement>) => {
    if (
      event.target instanceof Element &&
      event.target.closest(
        ".local-media-link-group, .local-media-inline-preview",
      )
    )
      handleClick(event);
  };
  const only = parts[0];
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: click is delegated to the media controls inside
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard activation stays on those controls
    <div
      className={codeFenceRootClass}
      ref={rootRef}
      onClick={handleMediaClick}
    >
      {parts.length === 1 && only?.kind === "html" ? (
        <InnerHtml className={className} trustedHtml={only.html} />
      ) : (
        <div className={styles.markdownParts}>
          {parts.map((part, index) =>
            part.kind === "html" ? (
              <InnerHtml
                key={index}
                className={className}
                trustedHtml={part.html}
              />
            ) : (
              <CockpitVisualization
                key={`${index}:${part.path}`}
                path={part.path}
                href={part.href}
                title={part.title}
                fallbackHtml={part.html}
                markdownClassName={className}
                onToggle={onVisualizationToggle}
              />
            ),
          )}
        </div>
      )}
      {modal && (
        <LocalMediaModal
          path={modal.path}
          mediaType={modal.mediaType}
          onClose={closeModal}
        />
      )}
      {diagramViewer}
    </div>
  );
}
