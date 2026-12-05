import {
  getMostUsedSubscriptionUsageWindow,
  type ProviderName,
  type ProviderSubscriptionUsageWindow,
} from "@yep-anywhere/shared";
import { useEffect, useRef } from "react";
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

/** Coming back after this long asks the provider again. */
export const COCKPIT_USAGE_REFRESH_MS = 10 * 60 * 1000;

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
  const { usage, refresh } = useProviderSubscriptionUsage(provider);
  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;
  const reported = usage !== null;
  // No timer of its own: the number refreshes when the view opens and when
  // the user comes back to it after a while. Only a provider that reported
  // once is asked again, so one without usage costs one request per visit.
  useEffect(() => {
    if (!reported) return undefined;
    let fetchedAt = Date.now();
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - fetchedAt < COCKPIT_USAGE_REFRESH_MS) return;
      fetchedAt = Date.now();
      void refreshRef.current();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [reported]);
  // Without a model only the provider-wide windows count; the fullest binds.
  const window = getMostUsedSubscriptionUsageWindow(usage);
  if (!window) return null;
  const brand = cockpitProviderBrand(provider);
  const percent = Math.round(Math.min(100, Math.max(0, window.usedPercent)));
  // Providers report a reset a few seconds off the full minute; 01:59:59
  // should read as 02:00.
  const resetAt = window.resetsAt ? Date.parse(window.resetsAt) : Number.NaN;
  // A reset already past says nothing until the next refresh brings the new one.
  const reset =
    Number.isNaN(resetAt) || resetAt <= Date.now()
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
