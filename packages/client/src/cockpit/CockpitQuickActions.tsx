import type { ProviderName } from "@yep-anywhere/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, ButtonBase } from "../components/ui/Button";
import {
  Menu,
  MenuItem,
  MenuLinkItem,
  useMenuTrigger,
} from "../components/ui/Menu";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import { useTextTooltipAttributes } from "../hooks/useTooltipAppearance";
import { useModelSettings } from "../hooks/useModelSettings";
import { useProviders } from "../hooks/useProviders";
import { useServerSettings } from "../hooks/useServerSettings";
import { Spinner } from "../components/ui/Spinner";
import { useI18n } from "../i18n";
import { writeClipboardText } from "../lib/clipboard";
import styles from "./CockpitQuickActions.module.css";
import { PcIcon } from "./pocketclot/PcIcon";
import {
  CockpitAccountField,
  CockpitModelField,
  CockpitThinkingField,
} from "./CockpitRunSettings";
import {
  type CockpitLaunchSelection,
  launchableProviders,
  launchChoices,
  selectionForProvider,
} from "./core/newSession";
import type { CockpitTranscriptEntry } from "./core/sessionDetail";
import {
  buildCockpitResumeCommand,
  cockpitResumeTarget,
  openCockpitTerminal,
} from "./core/terminalCommand";
import type { CockpitComposerSessionPort } from "./useCockpitComposer";
import { useCockpitHandoff } from "./useCockpitHandoff";

export interface CockpitQuickActionsProps {
  /** Per-session auto read-aloud switch; the entry is hidden without it. */
  autoReadAloud?: { enabled: boolean; toggle: () => void };
  /** Per-session "own model only" switch; the entry is hidden without it. */
  ownModelOnly?: { enabled: boolean; failed: boolean; toggle: () => void };
  basePath: string;
  classicHref?: string;
  entries: readonly CockpitTranscriptEntry[];
  port: CockpitComposerSessionPort;
  projectId: string;
  sessionId: string;
  sessionTitle: string;
  /** The session is busy here or in another program; no handoff then. */
  busy: boolean;
  /**
   * Offers the handoff as a visible button: the last turn failed, or the
   * context is nearly full. Otherwise it waits in the menu.
   */
  suggestHandoff?: "crashed" | "full";
}

/** What the last menu action reported, shown on the trigger for a moment. */
type QuickActionNotice =
  | "idle"
  | "terminal-opened"
  | "terminal-copied"
  | "id-copied"
  | "error";

/**
 * Short commands for the open session: open it in a terminal, copy its id to
 * mention it elsewhere, or hand it over to a fresh session with a chosen
 * model and thinking level.
 */
export function CockpitQuickActions({
  autoReadAloud,
  ownModelOnly,
  basePath,
  busy: sessionBusy,
  classicHref,
  entries,
  port,
  projectId,
  sessionId,
  sessionTitle,
  suggestHandoff,
}: CockpitQuickActionsProps) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const menu = useMenuTrigger();
  // The handoff itself refuses a session another program owns.
  const busy = sessionBusy || port.status.owner === "external";
  const [dialog, setDialog] = useState<"handoff" | "resume" | null>(null);
  const [notice, setNotice] = useState<QuickActionNotice>("idle");
  const handoff = useCockpitHandoff({
    basePath,
    entries,
    port,
    projectId,
    sessionId,
    sourceTitle: sessionTitle,
  });
  const visibleSessionId = port.actualSessionId ?? sessionId;
  const target = cockpitResumeTarget({
    provider: port.session?.provider,
    projectId,
    sessionId: visibleSessionId,
  });
  const command = buildCockpitResumeCommand(target);

  useEffect(() => {
    if (notice === "idle") return;
    const timer = setTimeout(() => setNotice("idle"), 3500);
    return () => clearTimeout(timer);
  }, [notice]);

  // The Mac app opens Terminal itself; a browser can only copy the command.
  const openTerminal = async () => {
    if (!target || !command) return;
    if (await openCockpitTerminal(target)) {
      setNotice("terminal-opened");
      return;
    }
    setNotice(
      (await writeClipboardText(command)) ? "terminal-copied" : "error",
    );
  };

  const copySessionId = async () => {
    setNotice(
      (await writeClipboardText(visibleSessionId)) ? "id-copied" : "error",
    );
  };

  const noticeText =
    notice === "terminal-opened"
      ? t("cockpitQuickTerminalOpened")
      : notice === "terminal-copied"
        ? t("cockpitQuickTerminalCopied")
        : notice === "id-copied"
          ? t("cockpitQuickSessionIdCopied")
          : notice === "error"
            ? t("cockpitQuickCopyFailed")
            : ownModelOnly?.failed
              ? t("cockpitQuickOwnModelFailed")
              : "";

  const label = t("cockpitQuickActions");
  const crashed = suggestHandoff === "crashed";
  const freshLabel = t(
    crashed ? "cockpitQuickResume" : "cockpitQuickHandoffFresh",
  );
  const freshTooltip = useTextTooltipAttributes(
    crashed ? t("cockpitQuickResumeHint") : t("cockpitQuickHandoffFreshFull"),
  );
  const openDialog = (kind: "handoff" | "resume") => {
    handoff.reset();
    setDialog(kind);
  };
  const tooltip = useTextTooltipAttributes(
    noticeText ||
      (autoReadAloud?.enabled
        ? `${label} · ${t("cockpitQuickAutoReadOn")}`
        : label),
  );

  return (
    <div className={styles.root}>
      {suggestHandoff && !busy && (
        <Button
          {...freshTooltip}
          aria-label={freshLabel}
          onClick={() => openDialog(crashed ? "resume" : "handoff")}
          size="large"
          touchTarget="large"
          variant="attention-outline"
        >
          <PcIcon name="loop" />
          <span className={styles.freshLabel}>{freshLabel}</span>
        </Button>
      )}
      <ButtonBase
        {...menu.triggerProps}
        {...tooltip}
        aria-label={label}
        className={styles.trigger}
        data-auto-read={autoReadAloud?.enabled ? "on" : undefined}
      >
        <PcIcon name="more-vert" size="var(--pc-ic-lg)" />
        {autoReadAloud?.enabled && (
          <span aria-hidden="true" className={styles.autoReadBadge} />
        )}
        <span aria-live="polite" className={styles.srOnly}>
          {noticeText}
        </span>
      </ButtonBase>
      <Menu
        open={menu.open}
        anchorRef={menu.anchorRef}
        onClose={menu.close}
        aria-label={t("cockpitQuickActions")}
        layout="roomy"
        offset={8}
        placement="bottom-end"
      >
        <MenuItem
          disabled={!command}
          onSelect={() => void openTerminal()}
          icon={<PcIcon name="desktop-windows" />}
          tooltip={`${t("cockpitQuickTerminalHint")} ${command ?? t("cockpitQuickTerminalUnavailable")}`}
        >
          {t("cockpitQuickTerminal")}
        </MenuItem>
        <MenuItem
          onSelect={() => void copySessionId()}
          icon={<PcIcon name="copy" />}
          tooltip={`${t("cockpitQuickSessionIdHint")} ${visibleSessionId}`}
        >
          {t("cockpitQuickSessionId")}
        </MenuItem>
        <MenuItem
          disabled={busy}
          onSelect={() => openDialog("handoff")}
          icon={<PcIcon name="loop" />}
          tooltip={t(
            busy ? "cockpitQuickHandoffBusy" : "cockpitQuickHandoffHint",
          )}
        >
          {t("cockpitQuickHandoff")}
        </MenuItem>
        <MenuItem
          disabled={busy}
          onSelect={() => openDialog("resume")}
          icon={<PcIcon name="play" />}
          tooltip={t(
            busy ? "cockpitQuickHandoffBusy" : "cockpitQuickResumeHint",
          )}
        >
          {t("cockpitQuickResume")}
        </MenuItem>
        {autoReadAloud && (
          <MenuItem
            checked={autoReadAloud.enabled}
            onSelect={autoReadAloud.toggle}
            icon={<PcIcon name="speaker" />}
            tooltip={t("cockpitQuickAutoReadHint")}
          >
            {t("cockpitQuickAutoRead")}
          </MenuItem>
        )}
        {ownModelOnly && (
          <MenuItem
            checked={ownModelOnly.enabled}
            onSelect={ownModelOnly.toggle}
            icon={<PcIcon name="person" />}
            tooltip={t("cockpitQuickOwnModelHint")}
          >
            {t("cockpitQuickOwnModel")}
          </MenuItem>
        )}
        {classicHref && (
          <MenuLinkItem
            href={classicHref}
            icon={<PcIcon name="open-in-new" />}
            onNavigate={(event) => {
              event.preventDefault();
              navigate(classicHref);
            }}
          >
            {t("cockpitSessionClassic")}
          </MenuLinkItem>
        )}
      </Menu>
      {dialog && (
        <HandoffDialog
          busy={busy}
          handoff={handoff}
          kind={dialog}
          onClose={() => setDialog(null)}
          port={port}
        />
      )}
    </div>
  );
}

function HandoffDialog({
  busy,
  handoff,
  kind,
  onClose,
  port,
}: {
  busy: boolean;
  handoff: ReturnType<typeof useCockpitHandoff>;
  /** A broken-off session is read by the new one instead of summarising. */
  kind: "handoff" | "resume";
  onClose: () => void;
  port: CockpitComposerSessionPort;
}) {
  const { t } = useI18n();
  const { providers } = useProviders();
  const { settings } = useServerSettings();
  const { thinkingMode, effortLevel } = useModelSettings();
  const legacy = useMemo(
    () => ({ thinkingMode, effortLevel }),
    [effortLevel, thinkingMode],
  );
  const launchable = useMemo(() => launchableProviders(providers), [providers]);
  const [selection, setSelection] = useState<CockpitLaunchSelection | null>(
    null,
  );
  const dialogRef = useRef<HTMLDialogElement>(null);
  const running =
    handoff.phase === "summarizing" || handoff.phase === "starting";
  // An approval the session asks for mid-handoff sits behind this modal, so
  // Cancel must stay reachable then; cancelling abandons the handoff.
  const waitingApproval =
    handoff.phase === "summarizing" && port.processState === "waiting-input";
  const canCancel = !running || waitingApproval;
  const resuming = kind === "resume";
  const cancel = () => {
    handoff.reset();
    onClose();
  };

  // Start from the session's own provider and model; the rest from the saved
  // new-session defaults.
  useEffect(() => {
    if (selection || settings === null || launchable.length === 0) return;
    const provider =
      launchable.find((entry) => entry.name === port.session?.provider) ??
      launchable[0];
    if (!provider) return;
    const base = selectionForProvider(
      settings?.newSessionDefaults,
      provider,
      legacy,
      port.permissionMode,
    );
    // Sessions report full model ids (claude-haiku-4-5-…) while the picker
    // lists aliases (haiku); an alias contained in the id is the same model.
    const model = port.session?.model;
    const models = provider.models ?? [];
    const match = model
      ? (models.find((entry) => entry.id === model) ??
        models.find((entry) => entry.id.length > 3 && model.includes(entry.id)))
      : undefined;
    setSelection(match ? { ...base, model: match.id } : base);
  }, [
    launchable,
    legacy,
    port.permissionMode,
    port.session,
    selection,
    settings,
  ]);

  // A native modal dialog keeps focus inside and the page behind it inert;
  // focus returns to where it was once the dialog closes.
  useEffect(() => {
    const dialog = dialogRef.current;
    const previous =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (dialog && typeof dialog.showModal === "function" && !dialog.open) {
      dialog.showModal();
    }
    return () => {
      if (dialog?.open) dialog.close();
      if (previous?.isConnected) previous.focus();
    };
  }, []);

  const providerInfo = launchable.find(
    (provider) => provider.name === selection?.provider,
  );
  const choices = selection ? launchChoices(selection, providerInfo, t) : null;
  const update = (patch: Partial<CockpitLaunchSelection>) =>
    setSelection((current) => (current ? { ...current, ...patch } : current));
  const chooseProvider = (name: ProviderName) => {
    const next = launchable.find((provider) => provider.name === name);
    if (!next) return;
    setSelection(
      selectionForProvider(
        settings?.newSessionDefaults,
        next,
        legacy,
        port.permissionMode,
      ),
    );
  };

  return (
    <dialog
      aria-labelledby="cockpit-handoff-title"
      className={styles.dialog}
      onCancel={(event) => {
        event.preventDefault();
        if (canCancel) cancel();
      }}
      ref={dialogRef}
    >
      <h2 id="cockpit-handoff-title">
        {t(resuming ? "cockpitQuickResume" : "cockpitQuickHandoff")}
      </h2>
      <p className={styles.explain}>
        {t(resuming ? "cockpitQuickResumeHint" : "cockpitHandoffExplain")}
      </p>

      {launchable.length > 1 && selection && (
        <SegmentedControl
          aria-label={t("newSessionProviderTitle")}
          className={styles.providers}
          disabled={running}
          options={launchable.map((provider) => ({
            value: provider.name,
            label: provider.displayName,
          }))}
          value={selection.provider}
          onChange={chooseProvider}
        />
      )}

      {choices && (
        <>
          <CockpitAccountField
            choices={choices}
            onChange={(modelProvider) => update({ modelProvider })}
            disabled={running}
          />
          <CockpitModelField
            disabled={running}
            models={choices.models}
            onChange={(model) => update({ model })}
            value={choices.effective.model}
          />
          {choices.supportsThinking && (
            <CockpitThinkingField
              disabled={running}
              effort={choices.effective.effortLevel}
              effortOptions={choices.effortOptions}
              mode={choices.effective.thinkingMode}
              modes={choices.thinkingModes}
              onEffortChange={(effortLevel) => update({ effortLevel })}
              onModeChange={(thinkingMode) => update({ thinkingMode })}
            />
          )}
        </>
      )}

      {running && (
        <p className={styles.progress} role="status">
          <Spinner className={styles.spinner} />
          {handoff.phase === "summarizing"
            ? waitingApproval
              ? t("cockpitHandoffWaitingApproval")
              : t("cockpitHandoffSummarizing")
            : t("cockpitHandoffStarting")}
        </p>
      )}
      {handoff.error && (
        <p className={styles.error} role="alert">
          {handoff.error}
        </p>
      )}

      <div className={styles.actions}>
        <Button
          size="large"
          touchTarget="large"
          variant="outline"
          disabled={!canCancel}
          onClick={cancel}
          type="button"
        >
          {t("cockpitSessionMenuCancel")}
        </Button>
        <Button
          size="large"
          touchTarget="large"
          variant="primary"
          disabled={!choices || running || busy}
          onClick={() =>
            choices && void (resuming ? handoff.resume : handoff.start)(choices)
          }
          type="button"
        >
          {t(resuming ? "cockpitResumeStart" : "cockpitHandoffStart")}
        </Button>
      </div>
    </dialog>
  );
}
