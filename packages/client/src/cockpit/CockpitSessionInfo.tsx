import { useCallback, useEffect, useId, useRef, useState } from "react";
import { createSessionApi } from "../api/sessionClient";
import { ButtonBase } from "../components/ui/Button";
import { TextInput } from "../components/ui/Field";
import { Popover } from "../components/ui/Popover";
import { useCurrentSourceRuntime } from "../contexts/SourceRuntimeContext";
import { useI18n } from "../i18n";
import { getEffortLevelLabel, isEffortLevel } from "../lib/effortLevels";
import { loadSavedHosts } from "../lib/hostStorage";
import { resolveSourceKeyForSavedHost } from "../lib/sourceIdentity";
import type { SessionMetadata } from "../types";
import { cockpitContextUsage } from "./core/contextUsage";
import { cockpitModelName } from "./core/modelLabel";
import styles from "./CockpitSessionInfo.module.css";
import { PcIcon } from "./pocketclot/PcIcon";

interface CockpitSessionInfoProps {
  studio?: boolean;
  projectId: string;
  sessionId: string;
  processId?: string;
  title: string;
  session: SessionMetadata | null;
  projectPath: string | null;
  selfLabel?: string;
  onRename?: (title: string) => Promise<boolean>;
}

function sessionHost(
  sourceKey: string,
  selfLabel?: string,
): string | undefined {
  if (sourceKey === "local" && selfLabel) return selfLabel;
  const saved = loadSavedHosts().hosts.find(
    (host) => resolveSourceKeyForSavedHost(host) === sourceKey,
  );
  if (saved) return saved.displayName;
  if (sourceKey.startsWith("direct:")) {
    try {
      return new URL(sourceKey.slice("direct:".length)).hostname;
    } catch {
      return undefined;
    }
  }
  if (sourceKey === "local") return window.location.hostname;
  return undefined;
}

export function CockpitSessionInfo({
  studio,
  title,
  session,
  projectId,
  sessionId,
  processId,
  projectPath,
  selfLabel,
  onRename,
}: CockpitSessionInfoProps) {
  const { locale, t } = useI18n();
  const { sourceKey, transport } = useCurrentSourceRuntime();
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const restoreTitleFocus = useRef(false);
  const focusEditor = useCallback((input: HTMLInputElement | null) => {
    input?.focus({ preventScroll: true });
    input?.select();
  }, []);
  const editingRef = useRef(false);
  const savingRef = useRef(false);
  const closeAfterSave = useRef(false);
  const [open, setOpen] = useState(false);
  const [launchSettings, setLaunchSettings] =
    useState<SessionMetadata["effectiveLaunchSettings"]>();
  const [codexAccount, setCodexAccount] = useState<string>();
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);

  const usage = cockpitContextUsage(session?.contextUsage, locale);
  const percent =
    usage?.percent == null ? null : `${usage.percent.toLocaleString(locale)}%`;
  const badge = percent ?? usage?.compactUsed ?? "—";
  const modelSettings =
    launchSettings ??
    session?.effectiveLaunchSettings ??
    session?.effectiveModelSettings;
  const model = session?.model ?? modelSettings?.requestedModel;
  const effort = modelSettings?.effort;
  const effortLabel =
    modelSettings?.thinking?.type === "disabled"
      ? t("modelSettingsThinkingOffLabel")
      : effort
        ? isEffortLevel(effort)
          ? getEffortLevelLabel(effort, session?.provider, t)
          : effort
        : modelSettings?.thinking
          ? t("modelSettingsThinkingAutoLabel")
          : undefined;
  const context =
    percent && usage
      ? t("cockpitSessionContextUsageTitle", {
          percent,
          used: usage.compactUsed,
          window: usage.compactWindow,
        })
      : usage
        ? t("cockpitSessionContextTokensTitle", { used: usage.used })
        : t("cockpitSessionContextUnavailable");

  useEffect(() => {
    if (!open) return;
    let active = true;
    const api = createSessionApi((path, init) => transport.fetch(path, init));
    void api.getSessionMetadata(projectId, sessionId).then(
      ({ session, ownership }) => {
        if (!active) return;
        if (session.codexAccount) setCodexAccount(session.codexAccount);
        if (
          processId &&
          ownership.owner === "self" &&
          ownership.processId === processId
        ) {
          setLaunchSettings(session.effectiveLaunchSettings);
        }
      },
      () => {},
    );
    return () => {
      active = false;
      setLaunchSettings(undefined);
      setCodexAccount(undefined);
    };
  }, [open, processId, projectId, sessionId, transport]);

  useEffect(() => {
    const panel = panelRef.current;
    if (open && panel && !panel.contains(document.activeElement)) {
      panel.focus({ preventScroll: true });
    }
  }, [open]);

  useEffect(() => {
    if (draft === null && restoreTitleFocus.current) {
      restoreTitleFocus.current = false;
      titleRef.current?.focus({ preventScroll: true });
    }
  }, [draft]);

  const save = async ({ restoreFocus = false, close = false } = {}) => {
    if (close) closeAfterSave.current = true;
    if (savingRef.current) return;
    const next = editingRef.current ? draft?.trim() : undefined;
    if (next && next !== title && onRename) {
      savingRef.current = true;
      setSaving(true);
      setError(false);
      const saved = await onRename(next).catch(() => false);
      savingRef.current = false;
      setSaving(false);
      if (!saved) {
        closeAfterSave.current = false;
        setError(true);
        return;
      }
    }
    editingRef.current = false;
    restoreTitleFocus.current = restoreFocus;
    setDraft(null);
    if (closeAfterSave.current) {
      closeAfterSave.current = false;
      setOpen(false);
    }
  };

  const startEditing = () => {
    editingRef.current = true;
    setError(false);
    setDraft(title);
  };
  const cancelEditing = () => {
    if (savingRef.current) return;
    editingRef.current = false;
    restoreTitleFocus.current = true;
    setDraft(null);
    setError(false);
  };

  return (
    <>
      <ButtonBase
        aria-controls={open ? panelId : undefined}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t("cockpitSessionInfoTrigger", {
          context: percent
            ? t("cockpitSessionInfoContextPercent", { percent })
            : context,
        })}
        className={styles.trigger}
        onClick={() => {
          if (open) void save({ close: true });
          else setOpen(true);
        }}
        ref={triggerRef}
      >
        {studio && usage?.percent != null && (
          <svg aria-hidden="true" className={styles.meter} viewBox="0 0 24 24">
            <circle cx="12" cy="12" r="9" />
            <circle
              cx="12"
              cy="12"
              r="9"
              pathLength="100"
              strokeDasharray={`${usage.percent} 100`}
            />
          </svg>
        )}
        {badge}
      </ButtonBase>
      <Popover
        anchorRef={triggerRef}
        aria-labelledby={`${panelId}-heading`}
        className={styles.panel}
        id={panelId}
        onClose={(reason) => {
          if (reason === "hidden") setOpen(false);
          else void save({ close: true });
        }}
        onEscapeKeyDown={(event) => {
          if (!editingRef.current) return;
          event.preventDefault();
          cancelEditing();
        }}
        open={open}
        phoneSheet
        placement="bottom-start"
        ref={panelRef}
        role="dialog"
        surface="plain"
        tabIndex={-1}
      >
        <h2 className={styles.heading} id={`${panelId}-heading`}>
          {t("cockpitSessionInfoTitle")}
        </h2>
        {draft !== null && onRename ? (
          <TextInput
            aria-label={t("cockpitSessionMenuRenameInput")}
            onBlur={() => {
              if (editingRef.current) void save();
            }}
            onChange={(event) => setDraft(event.currentTarget.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.nativeEvent.isComposing &&
                event.keyCode !== 229
              ) {
                event.preventDefault();
                void save({ restoreFocus: true });
              }
            }}
            readOnly={saving}
            ref={focusEditor}
            value={draft}
          />
        ) : onRename ? (
          <ButtonBase
            aria-label={`${t("cockpitSessionMenuRename")}: ${title}`}
            className={styles.name}
            onClick={startEditing}
            ref={titleRef}
            title={title}
          >
            <span>{title}</span>
            <PcIcon name="edit" size="var(--pc-ic-sm)" />
          </ButtonBase>
        ) : (
          <p className={styles.name} title={title}>
            {title}
          </p>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {t("cockpitSessionMenuRenameError")}
          </p>
        )}
        <dl className={styles.details}>
          <dt>{t("newSessionModelTitle")}</dt>
          <dd>
            {!model || model === "default"
              ? t("processInfoDefaultModel")
              : cockpitModelName(model)}
          </dd>
          <dt>{t("cockpitRunThinkingLabel")}</dt>
          <dd>{effortLabel ?? "—"}</dd>
          {codexAccount && (
            <>
              <dt>{t("cockpitAccountLabel")}</dt>
              <dd>{codexAccount}</dd>
            </>
          )}
          <dt>{t("newSessionProjectPathLabel")}</dt>
          <dd className={styles.path} title={projectPath ?? undefined}>
            {projectPath ?? "—"}
          </dd>
          <dt>{t("cockpitSessionInfoHost")}</dt>
          <dd>{open ? sessionHost(sourceKey, selfLabel) || "—" : null}</dd>
          <dt>{t("cockpitSessionInfoContext")}</dt>
          <dd>{context}</dd>
        </dl>
      </Popover>
    </>
  );
}
