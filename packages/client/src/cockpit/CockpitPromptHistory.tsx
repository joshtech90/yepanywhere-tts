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
} from "react";
import { useI18n } from "../i18n";
import type { CockpitPromptHistoryEntry } from "./core/composer";
import styles from "./CockpitPromptHistory.module.css";

export interface CockpitPromptHistoryProps {
  entries: readonly CockpitPromptHistoryEntry[];
  frequent: readonly CockpitPromptHistoryEntry[];
  onRemove: (text: string) => void;
  onUse: (text: string) => void;
}

function HistoryIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M4 8V4m0 0h4M4 4l3.2 3.2A7 7 0 1 1 5 14" />
      <path d="M12 8v4l2.8 1.8" />
    </svg>
  );
}

export function CockpitPromptHistory({
  entries,
  frequent,
  onRemove,
  onUse,
}: CockpitPromptHistoryProps) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const recentPromptRefs = useRef(new Map<string, HTMLButtonElement>());
  const triggerRef = useRef<HTMLButtonElement>(null);
  const restoreFocusRef = useRef(false);

  useEffect(() => {
    if (!open || entries.length === 0) return;
    inputRef.current?.focus({ preventScroll: true });
  }, [entries.length, open]);

  useEffect(() => {
    if (entries.length === 0 && open) setOpen(false);
  }, [entries.length, open]);

  useEffect(() => {
    if (open || !restoreFocusRef.current) return;
    restoreFocusRef.current = false;
    triggerRef.current?.focus({ preventScroll: true });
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

  if (entries.length === 0) return null;

  const selectPrompt = (text: string) => {
    onUse(text);
    restoreFocusRef.current = true;
    setOpen(false);
  };
  return (
    <div className={styles.root}>
      <IconButton
        variant="outline"
        touchTarget="large"
        aria-controls="cockpit-prompt-history-panel"
        aria-expanded={open}
        aria-haspopup="dialog"
        label={t("cockpitPromptHistoryOpen")}
        className={styles.trigger}
        onClick={() => setOpen((current) => !current)}
        ref={triggerRef}
        type="button"
      >
        <HistoryIcon />
      </IconButton>
      <Popover
        open={open}
        anchorRef={triggerRef}
        placement="top-end"
        phoneSheet
        surface="card"
        maxHeight="min(28rem, 65dvh)"
        onClose={(reason) => {
          restoreFocusRef.current = reason === "escape";
          setOpen(false);
        }}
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
                    onClick={() => onRemove(entry.text)}
                    type="button"
                  >
                    ×
                  </IconButton>
                </li>
              ))}
            </ul>
          ) : (
            <p className={styles.empty} role="status">
              {t("cockpitPromptHistoryNoMatches")}
            </p>
          )}
        </section>
      </Popover>
    </div>
  );
}
