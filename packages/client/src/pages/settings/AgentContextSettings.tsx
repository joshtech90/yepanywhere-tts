import commandStyles from "./SettingsCommand.module.css";
import rowsStyles from "./SettingsRows.module.css";
import agentStyles from "./AgentContextSettings.module.css";
import { useCallback, useMemo, useState } from "react";
import {
  LATEX_MATH_RENDERING_CLIENT_CAPABILITY,
  buildEffectiveAgentContext,
} from "@yep-anywhere/shared";
import { Banner } from "../../components/ui/Banner";
import { Button } from "../../components/ui/Button";
import { Checkbox } from "../../components/ui/Checkbox";
import { Textarea } from "../../components/ui/Field";
import { useServerSettings } from "../../hooks/useServerSettings";
import type { ServerSettings } from "../../api/client";
import { useI18n } from "../../i18n";
import { SettingsItem } from "./SettingsItem";
import { useSettingsPaneTitle } from "./SettingsPaneTitleContext";
import { HideInSettingsSearch } from "./SettingsSearchContext";
import { SettingsSection } from "./SettingsSection";
import { useSettingsUndoBaseline } from "./SettingsUndoContext";

const MAX_LENGTH = 10000;

export function AgentContextSettings() {
  const { t } = useI18n();
  useSettingsPaneTitle(t("agentContextTitle"));
  const { settings, isLoading, error, updateSettings } = useServerSettings();
  const serverInstructions = settings?.globalInstructions ?? "";
  const serverLatexMathRendering =
    settings?.agentContextHints?.latexMathRendering ?? false;
  const serverVisualization =
    settings?.agentContextHints?.cockpitVisualizations ?? null;
  const [instructionsDraft, setInstructionsDraft] = useState<string>();
  const [latexDraft, setLatexDraft] = useState<boolean>();
  const [visualizationDraft, setVisualizationDraft] = useState<boolean>();
  const instructions = instructionsDraft ?? serverInstructions;
  const latexMathRendering = latexDraft ?? serverLatexMathRendering;
  const cockpitVisualizations = visualizationDraft ?? serverVisualization;
  const [isSaving, setIsSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const canConfigureVisualizations =
    settings?.agentContextHints?.cockpitVisualizations !== undefined;
  const instructionsChanged = instructions !== serverInstructions;
  const latexChanged = latexMathRendering !== serverLatexMathRendering;
  const visualizationChanged =
    visualizationDraft !== undefined &&
    visualizationDraft !== serverVisualization;
  const hasChanges =
    instructionsChanged || latexChanged || visualizationChanged;
  const effectiveAgentContext = useMemo(
    () =>
      buildEffectiveAgentContext({
        globalInstructions: instructions,
        hints: { latexMathRendering, cockpitVisualizations },
      }),
    [instructions, latexMathRendering, cockpitVisualizations],
  );

  // Header undo covers shown form values (saved or not), back to open-time.
  const undoState = useMemo(
    () =>
      settings
        ? {
            instructions,
            latexMathRendering,
            visualizationDraft,
          }
        : null,
    [settings, instructions, latexMathRendering, visualizationDraft],
  );
  const restoreUndoState = useCallback(
    (snapshot: NonNullable<typeof undoState>) => {
      setIsSaving(true);
      setInstructionsDraft(snapshot.instructions);
      setLatexDraft(snapshot.latexMathRendering);
      setVisualizationDraft(undefined);
      setSaveError(null);
      void updateSettings({
        globalInstructions: snapshot.instructions.trim() || undefined,
        agentContextHints: {
          latexMathRendering: snapshot.latexMathRendering,
        },
      })
        .then(() => {
          setInstructionsDraft(undefined);
          setLatexDraft(undefined);
          setVisualizationDraft(undefined);
        })
        .catch(() => {
          // surfaced via the hook's error state
        })
        .finally(() => setIsSaving(false));
    },
    [updateSettings],
  );
  useSettingsUndoBaseline(undoState, restoreUndoState);

  const handleSave = useCallback(async () => {
    setIsSaving(true);
    setSaveError(null);
    try {
      const updates: Partial<ServerSettings> = {};
      if (instructionsChanged)
        updates.globalInstructions = instructions.trim() || undefined;
      if (latexChanged || visualizationChanged) {
        updates.agentContextHints = {
          ...(latexChanged && { latexMathRendering }),
          ...(visualizationChanged && {
            cockpitVisualizations: visualizationDraft,
          }),
        };
      }
      await updateSettings(updates);
      setInstructionsDraft(undefined);
      setLatexDraft(undefined);
      setVisualizationDraft(undefined);
    } catch (err) {
      setSaveError(
        err instanceof Error ? err.message : t("agentContextSaveFailed"),
      );
    } finally {
      setIsSaving(false);
    }
  }, [
    instructions,
    instructionsChanged,
    latexChanged,
    latexMathRendering,
    visualizationChanged,
    visualizationDraft,
    t,
    updateSettings,
  ]);

  if (isLoading) {
    return <SettingsSection description={t("agentContextLoading")} />;
  }

  return (
    <SettingsSection
      description={t("agentContextDescription")}
      doc="topics/agent-context-injection.md#current-ya-placement"
      onSubmit={(event) => {
        event.preventDefault();
        if (hasChanges && !isSaving) void handleSave();
      }}
      keywords={[
        t("agentContextGlobalInstructions"),
        t("agentContextGlobalInstructionsDescription"),
        t("agentContextSuggestedLatexTitle"),
        t("agentContextSuggestedLatexDescription"),
        t("agentContextCockpitVisualizationsTitle"),
        t("agentContextCockpitVisualizationsDescription"),
      ]}
    >
      <div className={rowsStyles.group} data-settings-group>
        <SettingsItem
          label={t("agentContextGlobalInstructions")}
          description={t("agentContextGlobalInstructionsDescription")}
          layout="custom"
          containerProps={{
            style: { flexDirection: "column", alignItems: "stretch" },
          }}
        >
          <div className={rowsStyles.itemInfo} data-settings-info>
            <strong>{t("agentContextGlobalInstructions")}</strong>
            <p>{t("agentContextGlobalInstructionsDescription")}</p>
          </div>
          <Textarea
            mono
            disabled={isSaving}
            aria-label={t("agentContextGlobalInstructions")}
            value={instructions}
            onChange={(e) => {
              const value = e.target.value.slice(0, MAX_LENGTH);
              setInstructionsDraft(value);
              setSaveError(null);
            }}
            rows={10}
          />
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginTop: "var(--space-2)",
            }}
          >
            <span className={rowsStyles.hint}>
              {t("agentContextCharacters", {
                current: instructions.length.toLocaleString(),
                max: MAX_LENGTH.toLocaleString(),
              })}
            </span>
          </div>
        </SettingsItem>

        <HideInSettingsSearch>
          <div className={agentStyles.heading}>
            <strong>{t("agentContextSuggestedHintsTitle")}</strong>
            <p>{t("agentContextSuggestedHintsDescription")}</p>
          </div>
        </HideInSettingsSearch>

        <SettingsItem
          as="label"
          label={t("agentContextSuggestedLatexTitle")}
          description={t("agentContextSuggestedLatexDescription")}
          layout="custom"
        >
          <div className={rowsStyles.itemInfo} data-settings-info>
            <strong>{t("agentContextSuggestedLatexTitle")}</strong>
            <p>{t("agentContextSuggestedLatexDescription")}</p>
          </div>
          <Checkbox
            checked={latexMathRendering}
            disabled={isSaving}
            onCheckedChange={(nextLatexMathRendering) => {
              setLatexDraft(nextLatexMathRendering);
              setSaveError(null);
            }}
            aria-label={t("agentContextSuggestedLatexTitle")}
          />
        </SettingsItem>

        {canConfigureVisualizations && (
          <SettingsItem
            as="label"
            label={t("agentContextCockpitVisualizationsTitle")}
            description={t("agentContextCockpitVisualizationsDescription")}
            layout="custom"
          >
            <div className={rowsStyles.itemInfo} data-settings-info>
              <strong>{t("agentContextCockpitVisualizationsTitle")}</strong>
              <p>{t("agentContextCockpitVisualizationsDescription")}</p>
            </div>
            <Checkbox
              checked={cockpitVisualizations === true}
              disabled={isSaving}
              onCheckedChange={(value) => {
                setVisualizationDraft(value);
                setSaveError(null);
              }}
              aria-label={t("agentContextCockpitVisualizationsTitle")}
            />
          </SettingsItem>
        )}

        <HideInSettingsSearch>
          <div
            className={rowsStyles.item}
            style={{ flexDirection: "column", alignItems: "stretch" }}
          >
            <div className={rowsStyles.itemInfo} data-settings-info>
              <strong>{t("agentContextSuggestedLatexPreviewTitle")}</strong>
              <p>{t("agentContextSuggestedLatexPreviewDescription")}</p>
            </div>
            <pre className={commandStyles.preview}>
              {`[Client capabilities]\n${LATEX_MATH_RENDERING_CLIENT_CAPABILITY}`}
            </pre>
          </div>

          <details>
            <summary className={rowsStyles.hint}>
              {t("agentContextPreviewSummary")}
            </summary>
            <pre className={commandStyles.preview}>
              {effectiveAgentContext ?? t("agentContextPreviewEmpty")}
            </pre>
          </details>
        </HideInSettingsSearch>
      </div>

      <div className={rowsStyles.formActions}>
        <Button
          variant="primary"
          type="submit"
          disabled={!hasChanges || isSaving}
        >
          {isSaving ? t("providersSaving") : t("providersSave")}
        </Button>
      </div>
      {(saveError || error) && (
        <Banner tone="error">{saveError || error}</Banner>
      )}
    </SettingsSection>
  );
}
