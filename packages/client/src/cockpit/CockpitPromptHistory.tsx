import { Button, IconButton } from "../components/ui/Button";
import { TextInput } from "../components/ui/Field";
import { Popover } from "../components/ui/Popover";
import { SelectableCard } from "../components/ui/SelectableCard";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { useI18n } from "../i18n";
import type { CockpitPromptHistoryEntry } from "./core/composer";
import styles from "./CockpitPromptHistory.module.css";
import { PcIcon } from "./pocketclot/PcIcon";

export interface CockpitPromptHistoryProps {
  anchorRef: RefObject<HTMLButtonElement | null>;
  entries: readonly CockpitPromptHistoryEntry[];
  frequent: readonly CockpitPromptHistoryEntry[];
  onClose: (restoreFocus: boolean) => void;
  open: boolean;
  onRemove: (text: string) => void;
  onUse: (text: string) => void;
}

export function CockpitPromptHistory({
  anchorRef,
  entries,
  frequent,
  onClose,
  onRemove,
  onUse,
  open,
}: CockpitPromptHistoryProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const recentPromptRefs = useRef(new Map<string, HTMLButtonElement>());
  useEffect(() => {
    if (!open) return;
    inputRef.current?.focus({ preventScroll: true });
  }, [open]);

  const normalizedQuery = query.trim().toLowerCase();
  const visibleEntries = useMemo(
    () =>
      normalizedQuery
        ? entries.filter((entry) =>
            entry.text.toLowerCase().includes(normalizedQuery),
          )
        : entries,
    [entries, normalizedQuery],
  );
  const visibleFrequent = useMemo(
    () =>
      normalizedQuery
        ? frequent.filter((entry) =>
            entry.text.toLowerCase().includes(normalizedQuery),
          )
        : frequent,
    [frequent, normalizedQuery],
  );

  const focusRecentPrompt = (index: number) => {
    const entry = visibleEntries[index];
    if (!entry) return;
    recentPromptRefs.current.get(entry.text)?.focus({ preventScroll: true });
  };
  const handleFilterKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "ArrowDown" || visibleEntries.length === 0) return;
    event.preventDefault();
    focusRecentPrompt(0);
  };
  const handlePromptKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      focusRecentPrompt(Math.min(index + 1, visibleEntries.length - 1));
      return;
    }
    if (event.key !== "ArrowUp") return;
    event.preventDefault();
    if (index === 0) {
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    focusRecentPrompt(index - 1);
  };

  const selectPrompt = (text: string) => {
    // The chosen text lands in the message field, so the caller moves focus
    // there; only Escape returns it to the trigger.
    onUse(text);
    onClose(false);
  };
  return (
    <Popover
      open={open}
      anchorRef={anchorRef}
      placement="top-start"
      phoneSheet
      surface="card"
      maxHeight="min(28rem, 65dvh)"
      onClose={(reason) => onClose(reason === "escape")}
      returnFocus={false}
      aria-labelledby="cockpit-recent-prompts"
      className={styles.panel}
      id="cockpit-prompt-history-panel"
      role="dialog"
    >
      <label className={styles.search}>
        <span>{t("cockpitPromptHistoryFilter")}</span>
        <TextInput
          touchTarget="large"
          aria-label={t("cockpitPromptHistoryFilter")}
          onChange={(event) => setQuery(event.currentTarget.value)}
          onKeyDown={handleFilterKeyDown}
          placeholder={t("cockpitPromptHistoryFilter")}
          ref={inputRef}
          type="search"
          value={query}
        />
      </label>

      {visibleFrequent.length > 0 && (
        <section aria-labelledby="cockpit-frequent-prompts">
          <h2 id="cockpit-frequent-prompts">{t("cockpitPromptFrequent")}</h2>
          <div className={styles.frequent}>
            {visibleFrequent.map((entry) => (
              <SelectableCard
                variant="quiet"
                className={styles.frequentEntry}
                key={entry.text}
                onClick={() => selectPrompt(entry.text)}
                title={entry.text}
                type="button"
              >
                <span>{entry.text}</span>
                <small>
                  {t("cockpitPromptUseCount", { count: entry.useCount })}
                </small>
              </SelectableCard>
            ))}
          </div>
        </section>
      )}

      <section aria-labelledby="cockpit-recent-prompts">
        <h2 id="cockpit-recent-prompts">{t("cockpitPromptRecent")}</h2>
        {visibleEntries.length > 0 ? (
          <ul className={styles.recent}>
            {visibleEntries.map((entry, index) => (
              <li key={entry.text}>
                <Button
                  variant="ghost"
                  textFlow="truncate"
                  touchTarget="large"
                  className={styles.recentEntry}
                  onClick={() => selectPrompt(entry.text)}
                  onKeyDown={(event) => handlePromptKeyDown(event, index)}
                  ref={(node) => {
                    if (node) recentPromptRefs.current.set(entry.text, node);
                    else recentPromptRefs.current.delete(entry.text);
                  }}
                  title={entry.text}
                  type="button"
                >
                  {entry.text}
                </Button>
                <IconButton
                  variant="ghost"
                  touchTarget="large"
                  label={t("cockpitPromptRemove", {
                    prompt: entry.text,
                  })}
                  onClick={() => {
                    onRemove(entry.text);
                    if (entries.length > 1)
                      inputRef.current?.focus({ preventScroll: true });
                  }}
                  type="button"
                >
                  <PcIcon name="close" />
                </IconButton>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.empty} role="status">
            {t(
              entries.length > 0
                ? "cockpitPromptHistoryNoMatches"
                : "cockpitPromptHistoryEmpty",
            )}
          </p>
        )}
      </section>
    </Popover>
  );
}
