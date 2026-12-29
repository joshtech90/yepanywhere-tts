import styles from "./YepAnywhereLogo.module.css";
import { BrandWordmark } from "./BrandWordmark";

interface YepAnywhereGlyphProps {
  className?: string;
  size?: number;
}

export function YepAnywhereGlyph({
  className = "",
  size = 24,
}: YepAnywhereGlyphProps) {
  return (
    <svg
      viewBox="0 0 120 120"
      className={className}
      width={size}
      height={size}
      aria-hidden="true"
    >
      <rect width="120" height="120" rx="26" fill="var(--app-yep-green-dark)" />
      <path
        d="M26 88V32l34 37 34-37v56"
        fill="none"
        stroke="#ffffff"
        strokeWidth="11"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * YepAnywhereLogo - Brand logo component with dark/light mode support.
 *
 * Displays the Matrix wordmark with the app icon.
 * Automatically adapts colors based on current theme.
 */

interface YepAnywhereLogoProps {
  variant?: "default" | "login" | "monitor";
  /** Show compact version (icon + text) vs just text */
  showIcon?: boolean;
  /** Additional className for styling */
  className?: string;
}

export function YepAnywhereLogo({
  variant = "default",
  showIcon = true,
  className = "",
}: YepAnywhereLogoProps) {
  return (
    <span
      className={`${styles.root} ${variant === "login" ? styles.login : variant === "monitor" ? styles.monitor : ""} ${className}`}
    >
      {showIcon && <YepAnywhereGlyph className={styles.icon} />}
      <span className={styles.text}>
        <BrandWordmark className={styles.wordmark} />
      </span>
    </span>
  );
}
