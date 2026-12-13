import type { CockpitLaunchChoices } from "./core/newSession";
import { Select } from "../components/ui/Field";
import { SegmentedControl } from "../components/ui/SegmentedControl";
import type {
  EffortLevel,
  ModelInfo,
  PermissionMode,
  ThinkingMode,
} from "@yep-anywhere/shared";
import { useId } from "react";
import { type TranslationFn, useI18n } from "../i18n";
import type { EffortLevelOption } from "../lib/effortLevels";
import { cockpitModelName } from "./core/modelLabel";
import styles from "./CockpitRunSettings.module.css";

interface SegmentOption<T extends string> {
  value: T;
  label: string;
  tooltip?: string;
}

/** "GPT-6-Luna · gpt-6-luna" says the same thing twice; keep one. */
function cockpitModelOptionLabel(model: ModelInfo): string {
  if (!model.name || model.name.toLowerCase() === model.id.toLowerCase()) {
    return model.name || model.id;
  }
  return `${model.name} · ${model.id}`;
}

export function CockpitAccountField({
  choices,
  onChange,
  disabled,
}: {
  choices: CockpitLaunchChoices;
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const { t } = useI18n();
  if (choices.accounts.length < 2) return null;
  return (
    <div className={styles.field}>
      <span className={styles.label}>{t("cockpitAccountLabel")}</span>
      <SegmentedControl
        aria-label={t("cockpitAccountLabel")}
        className={styles.segments}
        options={choices.accounts.map((account) => ({
          value: account.id,
          label: account.label,
        }))}
        value={
          choices.effective.modelProvider ??
          choices.accounts.find((account) => account.isDefault)?.id ??
          ""
        }
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  );
}

export interface CockpitModelFieldProps {
  compactLabels?: boolean;
  disabled?: boolean;
  models: ModelInfo[];
  onChange: (model: string) => void;
  value: string | null;
}

/** Model picker; a model the provider no longer lists stays selectable. */
export function CockpitModelField({
  compactLabels,
  disabled,
  models,
  onChange,
  value,
}: CockpitModelFieldProps) {
  const { t } = useI18n();
  const id = useId();
  const listed = value === null || models.some((model) => model.id === value);
  const optionLabel = (model: ModelInfo) => {
    if (!compactLabels) return cockpitModelOptionLabel(model);
    const name = cockpitModelName(model.id);
    return name === model.id ? model.name || name : name;
  };
  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={id}>
        {t("newSessionModelTitle")}
      </label>
      <Select
        touchTarget="large"
        className={styles.select}
        disabled={disabled || (models.length === 0 && listed)}
        id={id}
        onChange={(event) => onChange(event.target.value)}
        value={value ?? ""}
      >
        {value === null && (
          <option value="">{t("processInfoDefaultModel")}</option>
        )}
        {!listed && value !== null && (
          <option value={value}>
            {compactLabels ? cockpitModelName(value) : value}
          </option>
        )}
        {models.map((model) => (
          <option key={model.id} value={model.id}>
            {optionLabel(model)}
          </option>
        ))}
      </Select>
    </div>
  );
}

export interface CockpitThinkingFieldProps {
  disabled?: boolean;
  effort: EffortLevel;
  effortOptions: EffortLevelOption[];
  mode: ThinkingMode;
  modes: ThinkingMode[];
  onEffortChange: (effort: EffortLevel) => void;
  onModeChange: (mode: ThinkingMode) => void;
}

/**
 * Thinking as one choice: Off, Auto, then the effort levels directly.
 * Choosing a level means "think at this level", so a separate On switch is
 * not needed.
 */
function cockpitThinkingOptions(
  modes: ThinkingMode[],
  effortOptions: EffortLevelOption[],
  t: TranslationFn,
): SegmentOption<string>[] {
  const options: SegmentOption<string>[] = [];
  if (modes.includes("off")) {
    options.push({ value: "off", label: t("modelSettingsThinkingOffLabel") });
  }
  if (modes.includes("auto")) {
    options.push({ value: "auto", label: t("modelSettingsThinkingAutoLabel") });
  }
  if (modes.includes("on")) {
    for (const option of effortOptions) {
      options.push({
        value: `on:${option.value}`,
        label: option.label,
        tooltip: option.description,
      });
    }
  }
  return options;
}

function cockpitThinkingValue(mode: ThinkingMode, effort: EffortLevel): string {
  return mode === "on" ? `on:${effort}` : mode;
}

/** Applies a choice from `cockpitThinkingOptions`. */
function applyCockpitThinking(
  next: string,
  onModeChange: (mode: ThinkingMode) => void,
  onEffortChange: (effort: EffortLevel) => void,
) {
  if (next === "off" || next === "auto") {
    onModeChange(next);
    return;
  }
  onModeChange("on");
  onEffortChange(next.slice(3) as EffortLevel);
}

export function CockpitThinkingField({
  disabled,
  effort,
  effortOptions,
  mode,
  modes,
  onEffortChange,
  onModeChange,
}: CockpitThinkingFieldProps) {
  const { t } = useI18n();
  const options = cockpitThinkingOptions(modes, effortOptions, t);
  const value = cockpitThinkingValue(mode, effort);
  const select = (next: string) =>
    applyCockpitThinking(next, onModeChange, onEffortChange);

  return (
    <div className={styles.field}>
      <span className={styles.label}>{t("cockpitRunThinkingLabel")}</span>
      <SegmentedControl
        aria-label={t("cockpitRunThinkingLabel")}
        className={styles.segments}
        disabled={disabled}
        onChange={select}
        options={options}
        value={value}
      />
    </div>
  );
}

interface CockpitPermissionFieldProps {
  modes: PermissionMode[];
  onChange: (mode: PermissionMode) => void;
  value: PermissionMode;
}

export function CockpitPermissionField({
  modes,
  onChange,
  value,
}: CockpitPermissionFieldProps) {
  const { t } = useI18n();
  const labels: Record<PermissionMode, string> = {
    default: t("modeDefaultLabel"),
    acceptEdits: t("modeAcceptEditsLabel"),
    plan: t("modePlanLabel"),
    bypassPermissions: t("modeBypassPermissionsLabel"),
    auto: t("modeAutoLabel"),
  };
  const descriptions: Record<PermissionMode, string> = {
    default: t("modeDefaultDescription"),
    acceptEdits: t("modeAcceptEditsDescription"),
    plan: t("modePlanDescription"),
    bypassPermissions: t("modeBypassPermissionsDescription"),
    auto: t("modeAutoDescription"),
  };
  const label = t("newSessionModeTitle");
  return (
    <div className={styles.field}>
      <span className={styles.label}>{label}</span>
      <SegmentedControl
        aria-label={label}
        className={styles.segments}
        onChange={onChange}
        options={modes.map((mode) => ({
          value: mode,
          label: labels[mode],
          tooltip: descriptions[mode],
        }))}
        value={value}
      />
    </div>
  );
}
