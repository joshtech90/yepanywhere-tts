import {
  getMostUsedSubscriptionUsageWindow,
  type ProviderName,
  type ProviderSubscriptionUsageWindow,
} from "@yep-anywhere/shared";
import { useProviderSubscriptionUsage } from "../hooks/useProviderSubscriptionUsage";
import { type TranslationFn, useI18n } from "../i18n";
import styles from "./CockpitNow.module.css";
import {
  cockpitProviderBrand,
  cockpitProviderBrandName,
} from "./CockpitProviderLogo";

/** From here on a window reads as nearly used up. */
export const COCKPIT_USAGE_WARN_PERCENT = 80;

const PROVIDERS: readonly ProviderName[] = ["claude", "codex"];

function windowLabel(
  window: ProviderSubscriptionUsageWindow,
  t: TranslationFn,
): string {
  const minutes = window.windowDurationMinutes;
  if (minutes === 7 * 24 * 60) return t("cockpitNowUsageWeek");
  if (minutes && minutes % 60 === 0) {
    return t("cockpitNowUsageHours", { hours: minutes / 60 });
  }
  return "";
}

function UsagePart({ provider }: { provider: ProviderName }) {
  const { locale, t } = useI18n();
  const { usage } = useProviderSubscriptionUsage(provider);
  // Without a model only the provider-wide windows count; the fullest binds.
  const window = getMostUsedSubscriptionUsageWindow(usage);
  if (!window) return null;
  const brand = cockpitProviderBrand(provider);
  const percent = Math.round(Math.min(100, Math.max(0, window.usedPercent)));
  // Providers report a reset a few seconds off the full minute; 01:59:59
  // should read as 02:00.
  const resetAt = window.resetsAt ? Date.parse(window.resetsAt) : Number.NaN;
  const reset = Number.isNaN(resetAt)
    ? null
    : new Date(Math.round(resetAt / 60_000) * 60_000);
  const resetLabel = reset
    ? new Intl.DateTimeFormat(locale, {
        weekday: "short",
        hour: "2-digit",
        minute: "2-digit",
      }).format(reset)
    : null;
  return (
    <span
      className={styles.usagePart}
      data-warn={percent >= COCKPIT_USAGE_WARN_PERCENT ? "true" : undefined}
    >
      {t("cockpitNowUsage", {
        provider: brand ? cockpitProviderBrandName(brand) : provider,
        percent,
        window: windowLabel(window, t),
      }).trim()}
      {resetLabel && `, ${t("cockpitNowUsageReset", { time: resetLabel })}`}
    </span>
  );
}

/**
 * How much of the subscription is used, one quiet line under the "Jetzt"
 * title, so the user sees before a long job whether the week still carries
 * it. Providers that report nothing stay out.
 */
export function CockpitNowUsage() {
  return (
    <p className={styles.usage}>
      {PROVIDERS.map((provider) => (
        <UsagePart key={provider} provider={provider} />
      ))}
    </p>
  );
}
