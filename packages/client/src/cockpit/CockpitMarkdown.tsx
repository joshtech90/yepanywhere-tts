import { memo, useMemo } from "react";
import {
  buildProjectFileViewerHref,
  parseLocalResourceHref,
} from "@yep-anywhere/shared";
import { InnerHtml } from "../components/ui/InnerHtml";
import { SessionMetadataProvider } from "../contexts/SessionMetadataContext";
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

export const CockpitMarkdown = memo(function CockpitMarkdown({
  html,
  className,
  basePath = "",
  projectId,
  sessionId,
  onVisualizationToggle,
  visualizationsEnabled,
}: {
  html: string;
  className?: string;
  basePath?: string;
  projectId?: string;
  sessionId?: string;
  onVisualizationToggle: () => void;
  visualizationsEnabled: boolean;
}) {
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
  const only = parts[0];
  if (parts.length === 1 && only?.kind === "html") {
    return <InnerHtml className={className} trustedHtml={only.html} />;
  }
  return (
    <SessionMetadataProvider
      projectId={projectId ?? ""}
      projectPath={null}
      sessionId={sessionId ?? ""}
    >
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
    </SessionMetadataProvider>
  );
});
