import { useState } from "react";
import { Link } from "react-router-dom";
import { SERVER_CAPABILITIES, serverHasCapability } from "@yep-anywhere/shared";
import { InlineArtifactPreview } from "../components/InlineArtifactPreview";
import { useCurrentSourceRuntime } from "../contexts/SourceRuntimeContext";
import { useRetainedVersionInfo } from "../hooks/useVersion";
import { Button } from "../components/ui/Button";
import { InnerHtml } from "../components/ui/InnerHtml";
import { useLocalFileScope } from "../hooks/useLocalFileScope";
import { useI18n } from "../i18n";
import styles from "./CockpitVisualization.module.css";

export function CockpitVisualization({
  path,
  title,
  href,
  fallbackHtml,
  markdownClassName,
  onToggle,
}: {
  path: string;
  title: string;
  href: string;
  fallbackHtml: string;
  markdownClassName?: string;
  onToggle: () => void;
}) {
  const { t } = useI18n();
  const scope = useLocalFileScope();
  const runtime = useCurrentSourceRuntime();
  const version = useRetainedVersionInfo(runtime.sourceKey);
  const [open, setOpen] = useState(false);
  if (location.protocol === "yepapp:" && scope) {
    return (
      <p className={markdownClassName}>
        <Link to={`${href}&sessionId=${encodeURIComponent(scope.sessionId)}`}>
          {title}
        </Link>
      </p>
    );
  }
  if (
    location.protocol === "chrome-extension:" ||
    !scope ||
    !serverHasCapability(version, SERVER_CAPABILITIES.artifactRelayPreview.name)
  ) {
    return (
      <InnerHtml className={markdownClassName} trustedHtml={fallbackHtml} />
    );
  }
  const viewerPath = `${href}&sessionId=${encodeURIComponent(scope.sessionId)}`;
  return (
    <div className={styles.visualization}>
      <div className={styles.actions}>
        <Button
          type="button"
          variant="secondary"
          size="large"
          textFlow="wrap"
          touchTarget="large"
          aria-expanded={open}
          onClick={() => {
            onToggle();
            setOpen((previous) => !previous);
          }}
        >
          {t(open ? "cockpitVisualizationHide" : "cockpitVisualizationShow", {
            title,
          })}
        </Button>
        <Link to={viewerPath} target="_blank" rel="noopener noreferrer">
          {t("cockpitVisualizationOpenViewer")}
        </Link>
      </div>
      {open && (
        <InlineArtifactPreview
          path={path}
          title={title}
          sessionId={scope.sessionId}
        />
      )}
    </div>
  );
}
