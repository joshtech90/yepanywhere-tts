import { Button } from "../components/ui/Button";
import {
  Menu,
  MenuGroup,
  MenuItem,
  MenuSeparator,
  useMenuTrigger,
} from "../components/ui/Menu";
import type { ReactNode } from "react";
import styles from "./CockpitChoiceChip.module.css";

export interface CockpitChoiceOption<T extends string> {
  value: T;
  label: string;
  /** A muted second line in the menu, never on the page. */
  description?: string;
  tooltip?: string;
}

export interface CockpitChoiceChipProps<T extends string> {
  /** What is being chosen; the menu heading, tooltip and accessible name. */
  label: string;
  icon?: ReactNode;
  options: CockpitChoiceOption<T>[];
  value: T | null;
  /** Shown on the chip; defaults to the chosen option's label. */
  valueLabel?: string;
  onChange: (value: T) => void;
  disabled?: boolean;
  /** Further actions below the choices, such as "Choose folder…". */
  actions?: ReactNode;
}

function ChevronIcon() {
  return (
    <svg className={styles.chevron} viewBox="0 0 24 24" aria-hidden="true">
      <path d="m7 10 5 5 5-5" />
    </svg>
  );
}

/**
 * One compact setting as a small button that shows the current choice and
 * opens a menu of the alternatives (Joscha 02.12.2026: settings as small
 * choice buttons, no labels or explanations on the page).
 */
export function CockpitChoiceChip<T extends string>({
  label,
  icon,
  options,
  value,
  valueLabel,
  onChange,
  disabled,
  actions,
}: CockpitChoiceChipProps<T>) {
  const menu = useMenuTrigger();
  const shown =
    valueLabel ?? options.find((option) => option.value === value)?.label;
  return (
    <>
      <Button
        {...menu.triggerProps}
        aria-label={shown ? `${label}: ${shown}` : label}
        className={styles.chip}
        disabled={disabled}
        size="small"
        textFlow="truncate"
        title={label}
        touchTarget="large"
        type="button"
        variant="outline"
      >
        {icon && <span className={styles.icon}>{icon}</span>}
        <span className={styles.value}>{shown ?? label}</span>
        <ChevronIcon />
      </Button>
      <Menu
        anchorRef={menu.anchorRef}
        aria-label={label}
        maxHeight="min(60vh, 30rem)"
        onClose={menu.close}
        open={menu.open}
        phoneSheet
      >
        <MenuGroup label={label}>
          {options.map((option) => (
            <MenuItem
              checked={option.value === value}
              description={option.description}
              key={option.value}
              kind="radio"
              // Choosing what is already chosen changes nothing; a provider
              // switch would otherwise reload that provider's defaults.
              onSelect={() => {
                if (option.value !== value) onChange(option.value);
              }}
              tooltip={option.tooltip}
            >
              {option.label}
            </MenuItem>
          ))}
        </MenuGroup>
        {actions && (
          <>
            <MenuSeparator />
            {actions}
          </>
        )}
      </Menu>
    </>
  );
}
