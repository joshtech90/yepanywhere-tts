import type { CockpitLedTone } from "./core/statusLed";
import styles from "./CockpitStatusLed.module.css";

export interface CockpitStatusLedProps {
  label: string;
  tone: CockpitLedTone;
  quiet?: boolean;
}

/** A coloured dot whose meaning is carried by its accessible name. */
export function CockpitStatusLed({
  label,
  tone,
  quiet,
}: CockpitStatusLedProps) {
  return (
    <span
      aria-label={label}
      className={quiet ? `${styles.led} ${styles.quiet}` : styles.led}
      data-tone={tone}
      role="img"
      title={label}
    />
  );
}
