import { Button, ButtonBase } from "../components/ui/Button";
import { Popover } from "../components/ui/Popover";
import type {
  EffortLevel,
  ModelInfo,
  ThinkingMode,
} from "@yep-anywhere/shared";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { api } from "../api/client";
import { LongContextEffortWarningModal } from "../components/LongContextEffortWarningModal";
import { useMediaQuery } from "../hooks/useMediaQuery";
import { useLongContextEffortGuard } from "../hooks/useLongContextEffortGuard";
import {
  getShowThinkingSetting,
  useModelSettings,
} from "../hooks/useModelSettings";
import { useProviders } from "../hooks/useProviders";
import { useServerSettings } from "../hooks/useServerSettings";
import { useI18n } from "../i18n";
import {
  getEffortLevelLabel,
  getEffortLevelOptions,
  isEffortLevel,
  getThinkingModeOptions,
  resolveSupportedEffortLevel,
  resolveSupportedThinkingMode,
} from "../lib/effortLevels";
import { withVisibleModelSelection } from "../lib/modelCatalog";
import {
  getThinkingModeFromProcess,
  normalizeEffortLevel,
} from "../lib/modelConfigIndicator";
import { toThinkingOption } from "../lib/newSessionOptions";
import type { SessionMetadata, SessionStatus } from "../types";
import styles from "./CockpitModelControls.module.css";
import { PcIcon } from "./pocketclot/PcIcon";
import { cockpitModelName } from "./core/modelLabel";
import { CockpitThinkingField } from "./CockpitRunSettings";

export interface CockpitModelControlsProps {
  actualSessionId: string;
  contextUsage?: { label?: string; description: string };
  projectId: string;
  reconnectStream: () => void;
  session: SessionMetadata | null;
  setSessionModel: (model: string) => void;
  setStatus: (status: SessionStatus) => void;
  status: SessionStatus;
}

interface RunState {
  model: string | null;
  thinkingMode: ThinkingMode;
  effortLevel: EffortLevel;
}

function modelFamily(model: ModelInfo, fallback: string): string {
  const identity = `${model.resolvedModel ?? ""} ${model.id}`;
  if (
    /(^|[/:_\s-])(claude|opus|sonnet|haiku|fable|mythos)(?=$|[\W_])/i.test(
      identity,
    )
  ) {
    return "Claude";
  }
  if (/(^|[/:_\s-])gemini(?=$|[\W_])/i.test(identity)) return "Gemini";
  if (/(^|[/:_\s-])(gpt|o[134])(?=$|[\W_])/i.test(identity)) return "GPT";
  return fallback;
}

/**
 * Model and thinking for one session. With a live process the change applies
 * at once through the process config; without one it is what the next message
 * resumes with, the same stored choice the classic composer uses.
 */
export function CockpitModelControls({
  actualSessionId,
  contextUsage,
  reconnectStream,
  session,
  setSessionModel,
  setStatus,
  status,
}: CockpitModelControlsProps) {
  const { t } = useI18n();
  const panelId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const mobile = useMediaQuery("(max-width: 700px)");
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [applying, setApplying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [processModels, setProcessModels] = useState<ModelInfo[] | null>(null);
  const [current, setCurrent] = useState<RunState | null>(null);
  const [draft, setDraft] = useState<RunState | null>(null);
  const { providers } = useProviders();
  const { settings } = useServerSettings();
  const { thinkingMode, effortLevel, setThinkingMode, setEffortLevel } =
    useModelSettings();
  const processId = status.owner === "self" ? status.processId : undefined;
  const providerInfo = useMemo(
    () => providers.find((provider) => provider.name === session?.provider),
    [providers, session?.provider],
  );
  const effort = session?.effectiveModelSettings?.effort;
  const modelName = session?.model
    ? cockpitModelName(session.model)
    : t("processInfoDefaultModel");
  const effortLabel =
    effort && isEffortLevel(effort)
      ? getEffortLevelLabel(effort, session?.provider, t)
      : effort;
  const guard = useLongContextEffortGuard({
    provider: session?.provider,
    providerInfo,
    model:
      session?.effectiveModelSettings?.requestedModel ??
      session?.model ??
      undefined,
    contextTokens: session?.contextUsage?.inputTokens,
    settings: settings?.longContextEffortWarning,
    canFork: false,
    forkWithThinking: async () => {},
    translateEffort: t,
    noEffortLabel: t("longContextEffortWarningNoEffort"),
  });

  // Load what is in effect whenever the panel opens.
  // Only re-read on open or when the process changes, not on every
  // stored-setting update while the panel is being edited.
  // biome-ignore lint/correctness/useExhaustiveDependencies: see above
  useEffect(() => {
    if (!open) return;
    setError(null);
    // Never show or apply values read for an earlier process.
    setProcessModels(null);
    setCurrent(null);
    setDraft(null);
    if (!processId) {
      const idle = {
        model: session?.model ?? null,
        thinkingMode,
        effortLevel,
      };
      setLoading(false);
      setCurrent(idle);
      setDraft(idle);
      return;
    }
    let cancelled = false;
    setLoading(true);
    Promise.all([
      api.getProcessModels(processId),
      api.getProcessInfo(actualSessionId),
    ])
      .then(([modelsResult, infoResult]) => {
        if (cancelled) return;
        const process = infoResult.process;
        const live = {
          // The requested id matches the model list; the reported one can
          // be a resolved name or, after plan mode, a different model.
          model:
            process?.requestedModel ?? process?.model ?? session?.model ?? null,
          thinkingMode: getThinkingModeFromProcess(
            process?.thinking,
            process?.effort,
          ),
          effortLevel: normalizeEffortLevel(
            process?.effort,
            process?.provider ?? session?.provider,
          ),
        };
        setProcessModels(modelsResult.models);
        setCurrent(live);
        setDraft(live);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(
          err instanceof Error && err.message
            ? err.message
            : t("modelSwitchLoadFailed"),
        );
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, processId, actualSessionId]);

  const models = withVisibleModelSelection(
    processModels ?? providerInfo?.models ?? [],
    draft?.model,
    t("modelSelectionUnavailable"),
  );
  const modelInfo = models.find((model) => model.id === draft?.model) ?? null;
  const effortOptions = getEffortLevelOptions({
    provider: providerInfo ?? session?.provider,
    model: modelInfo,
    translate: t,
  });
  const thinkingModes = getThinkingModeOptions({
    provider: providerInfo ?? session?.provider,
    model: modelInfo,
    effortOptions,
  });
  const effective: RunState | null = draft
    ? {
        model: draft.model,
        thinkingMode: resolveSupportedThinkingMode(
          draft.thinkingMode,
          thinkingModes,
        ),
        effortLevel: resolveSupportedEffortLevel(
          draft.effortLevel,
          effortOptions,
        ),
      }
    : null;
  const supportsThinking =
    providerInfo?.supportsThinkingToggle !== false &&
    thinkingModes.some((mode) => mode !== "off");
  const dirty =
    effective !== null &&
    current !== null &&
    (effective.model !== current.model ||
      effective.thinkingMode !== current.thinkingMode ||
      (effective.thinkingMode === "on" &&
        effective.effortLevel !== current.effortLevel));

  const apply = async () => {
    if (!effective || !current || applying) return;
    setApplying(true);
    setError(null);
    try {
      const thinking = toThinkingOption(
        effective.thinkingMode,
        effective.effortLevel,
      );
      if (processId) {
        const verdict = await guard.guardEffortChange(
          thinking,
          toThinkingOption(current.thinkingMode, current.effortLevel),
        );
        if (verdict === "skip") {
          setApplying(false);
          return;
        }
        const result = await api.setProcessConfig(processId, {
          model: effective.model ?? undefined,
          thinking,
          showThinking: getShowThinkingSetting(),
        });
        if (result.model) setSessionModel(result.model);
        if (result.processId !== processId) {
          setStatus({ owner: "self", processId: result.processId });
          reconnectStream();
        }
      } else if (effective.model && effective.model !== current.model) {
        setSessionModel(effective.model);
      }
      setThinkingMode(effective.thinkingMode);
      setEffortLevel(effective.effortLevel);
      setOpen(false);
      triggerRef.current?.focus();
    } catch (err: unknown) {
      setError(
        err instanceof Error && err.message
          ? err.message
          : t("modelSwitchChangeFailed"),
      );
    } finally {
      setApplying(false);
    }
  };

  const pickerVisible = open && !guard.warning;
  useLayoutEffect(() => {
    if (pickerVisible) panelRef.current?.focus({ preventScroll: true });
  }, [pickerVisible]);

  const defaultLabel = t("processInfoDefaultModel");
  const fallbackFamily =
    providerInfo?.displayName ?? t("cockpitModelFamilyOther");
  // A session started on "claude-opus-5-5" while the catalog lists the
  // alias "opus" (resolving to it): show the alias once, checked, instead of
  // a second "Opus 5.5" row for the unlisted id.
  const listedModels = processModels ?? providerInfo?.models ?? [];
  const selectedId = effective?.model ?? null;
  const selectedAlias =
    selectedId && !listedModels.some((model) => model.id === selectedId)
      ? // "default" also resolves to a concrete model, but choosing it means
        // "whatever the account recommends", not this model.
        listedModels.find(
          (model) =>
            model.id !== "default" && model.resolvedModel === selectedId,
        )
      : undefined;
  const isChecked = (model: ModelInfo) =>
    selectedId === model.id || selectedAlias?.id === model.id;
  const modelLabel = (model: ModelInfo) =>
    model.id === "default"
      ? t("cockpitModelAuto")
      : model.name && model.name !== model.id
        ? model.name
        : cockpitModelName(model.id);
  const groups = new Map<string, ModelInfo[]>();
  for (const model of pickerVisible ? models : []) {
    if (selectedAlias && model.id === selectedId) continue;
    const family = modelFamily(model, fallbackFamily);
    const group = groups.get(family);
    if (group) group.push(model);
    else groups.set(family, [model]);
  }
  const familyOrder = new Set(["Claude", "Gemini", "GPT", ...groups.keys()]);
  const currentModel = current?.model
    ? cockpitModelName(
        models.find((model) => model.id === current.model)?.resolvedModel ??
          current.model,
      )
    : modelName;
  const currentEffort =
    !current || (!processId && effortLabel)
      ? effortLabel
      : current.thinkingMode === "on"
        ? getEffortLevelLabel(current.effortLevel, session?.provider, t)
        : t(
            current.thinkingMode === "off"
              ? "modelSettingsThinkingOffLabel"
              : "modelSettingsThinkingAutoLabel",
          );

  return (
    <div className={styles.root}>
      <ButtonBase
        aria-haspopup="dialog"
        aria-controls={pickerVisible ? panelId : undefined}
        aria-expanded={pickerVisible}
        aria-label={t("cockpitModelPanelTitle")}
        aria-describedby={contextUsage ? `${panelId}-context` : undefined}
        className={styles.trigger}
        onClick={() => setOpen((value) => !value)}
        ref={triggerRef}
        title={
          contextUsage && !contextUsage.label
            ? contextUsage.description
            : t("cockpitModelPanelTitle")
        }
      >
        <span className={styles.mobileIcon}>
          <PcIcon name="speed" size="var(--pc-ic-lg)" />
        </span>
        <span className={styles.modelLabel}>
          <strong>{modelName}</strong>
          {effortLabel && (
            <span className={styles.effort}>· {effortLabel}</span>
          )}
          <span className={styles.chevron}>
            <PcIcon name="chevron-down" size="var(--pc-ic-sm)" />
          </span>
        </span>
        {contextUsage?.label && (
          <span
            className={styles.contextBadge}
            title={contextUsage.description}
          >
            {contextUsage.label}
          </span>
        )}
        {contextUsage && (
          <span hidden id={`${panelId}-context`}>
            {contextUsage.description}
          </span>
        )}
      </ButtonBase>

      <Popover
        open={pickerVisible}
        anchorRef={triggerRef}
        placement="bottom-start"
        phoneSheet={mobile}
        surface="plain"
        ref={panelRef}
        tabIndex={-1}
        onClose={() => setOpen(false)}
        aria-label={t("cockpitModelPanelTitle")}
        className={styles.panel}
        id={panelId}
        role="dialog"
      >
        <div className={styles.panelHead}>
          <h2 className={styles.panelTitle}>{t("cockpitModelPanelTitle")}</h2>
          <p className={styles.note}>
            {currentModel}
            {currentEffort && ` · ${currentEffort}`}
          </p>
        </div>
        {loading || !effective ? (
          <p className={styles.note} role="status">
            {error ?? t("cockpitLoadingTitle")}
          </p>
        ) : (
          <>
            {effective.model === null && (
              <div className={styles.defaultModel}>
                <span className={styles.check}>
                  <PcIcon name="check" />
                </span>
                {defaultLabel}
              </div>
            )}
            {Array.from(familyOrder, (family, index) => {
              const group = groups.get(family);
              if (!group) return null;
              const groupId = `${panelId}-family-${index}`;
              return (
                <section aria-labelledby={groupId} key={family}>
                  <h3 className={styles.family} id={groupId}>
                    {family}
                  </h3>
                  {group.map((model) => {
                    const label = modelLabel(model);
                    const checked = isChecked(model);
                    return (
                      <Button
                        aria-pressed={checked}
                        className={styles.modelRow}
                        disabled={applying}
                        key={model.id}
                        onClick={() =>
                          setDraft(
                            (value) => value && { ...value, model: model.id },
                          )
                        }
                        size="large"
                        title={model.id}
                        touchTarget="large"
                        variant="ghost"
                      >
                        <span className={styles.check}>
                          {checked && <PcIcon name="check" />}
                        </span>
                        <span className={styles.modelName}>{label}</span>
                      </Button>
                    );
                  })}
                </section>
              );
            })}
            {supportsThinking && (
              <CockpitThinkingField
                presentation="chips"
                disabled={applying}
                effort={effective.effortLevel}
                effortOptions={effortOptions}
                mode={effective.thinkingMode}
                modes={thinkingModes}
                onEffortChange={(level) =>
                  setDraft((value) =>
                    value ? { ...value, effortLevel: level } : value,
                  )
                }
                onModeChange={(mode) =>
                  setDraft((value) =>
                    value ? { ...value, thinkingMode: mode } : value,
                  )
                }
              />
            )}
            {error && (
              <p className={styles.error} role="alert">
                {error}
              </p>
            )}
            <div className={styles.actions}>
              <Button
                variant="outline"
                size="large"
                touchTarget="large"
                onClick={() => {
                  setOpen(false);
                  triggerRef.current?.focus();
                }}
                type="button"
              >
                {t("cockpitNewSessionCancel")}
              </Button>
              <Button
                variant="primary"
                size="large"
                touchTarget="large"
                disabled={!dirty || applying}
                onClick={() => void apply()}
                title={t(
                  processId
                    ? "cockpitModelPanelAppliesNow"
                    : "cockpitModelPanelAppliesNext",
                )}
                type="button"
              >
                {t("cockpitModelPanelApply")}
              </Button>
            </div>
          </>
        )}
      </Popover>

      {guard.warning && (
        <LongContextEffortWarningModal
          busy={guard.warning.busy}
          canFork={guard.warning.canFork}
          contextTokens={guard.warning.contextTokens}
          currentEffortLabel={guard.warning.currentEffortLabel}
          nextEffortLabel={guard.warning.nextEffortLabel}
          onChoose={(choice) => void guard.choose(choice)}
        />
      )}
    </div>
  );
}
