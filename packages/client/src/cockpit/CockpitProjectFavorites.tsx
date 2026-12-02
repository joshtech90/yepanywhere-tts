import { Button } from "../components/ui/Button";
import type { CockpitProjectFavorite } from "@yep-anywhere/shared";
import { type MouseEvent, type ReactNode, useCallback, useState } from "react";
import { api } from "../api/client";
import { useServerSettings } from "../hooks/useServerSettings";
import { useI18n } from "../i18n";
import { CockpitSessionMenu } from "./CockpitSessionMenu";
import type { CockpitSessionMenuAnchor } from "./CockpitSessionRow";
import {
  folderKey,
  removeFavorite,
  renameFavorite,
} from "./core/projectFavorites";
import styles from "./CockpitProjectFavorites.module.css";
import { useCockpitLongPress } from "./useCockpitLongPress";

/** One change to the list, applied to the list as the server has it. */
export type CockpitProjectFavoritesChange = (
  current: CockpitProjectFavorite[],
) => CockpitProjectFavorite[];

export interface CockpitProjectFavoritesController {
  favorites: CockpitProjectFavorite[];
  /** False until the settings arrived; an empty list is not known yet. */
  ready: boolean;
  /** Applies a change; false when the server refused or is too old. */
  save: (change: CockpitProjectFavoritesChange) => Promise<boolean>;
  saving: boolean;
  failed: boolean;
}

/**
 * The favourite folders live in the server settings, so the Mac and the
 * phone see the same list for the same host. Each change is applied to the
 * list freshly read from the server, so a change made on the other device
 * in the meantime is kept rather than overwritten.
 */
export function useCockpitProjectFavorites(): CockpitProjectFavoritesController {
  const { settings, updateSetting } = useServerSettings();
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const ready = settings !== null;
  const favorites = settings?.cockpitProjectFavorites ?? [];
  const save = useCallback(
    async (change: CockpitProjectFavoritesChange) => {
      setSaving(true);
      setFailed(false);
      try {
        const { settings: current } = await api.getServerSettings();
        await updateSetting(
          "cockpitProjectFavorites",
          change(current.cockpitProjectFavorites ?? []),
        );
        return true;
      } catch {
        setFailed(true);
        return false;
      } finally {
        setSaving(false);
      }
    },
    [updateSetting],
  );
  return { favorites, ready, save, saving, failed };
}

interface FavoriteChipProps {
  favorite: CockpitProjectFavorite;
  selected: boolean;
  onChoose: (favorite: CockpitProjectFavorite) => void;
  onOpenMenu: (
    favorite: CockpitProjectFavorite,
    anchor: CockpitSessionMenuAnchor,
  ) => void;
}

function FavoriteChip({
  favorite,
  selected,
  onChoose,
  onOpenMenu,
}: FavoriteChipProps) {
  const longPress = useCockpitLongPress((point) => onOpenMenu(favorite, point));
  const handleContextMenu = (event: MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    // A keyboard-invoked context menu reports no pointer position.
    if (event.clientX === 0 && event.clientY === 0) {
      const rect = event.currentTarget.getBoundingClientRect();
      onOpenMenu(favorite, {
        x: rect.left,
        y: rect.bottom + 4,
        origin: event.currentTarget,
      });
      return;
    }
    onOpenMenu(favorite, {
      x: event.clientX,
      y: event.clientY,
      origin: event.currentTarget,
    });
  };
  return (
    <Button
      variant="outline"
      size="small"
      textFlow="truncate"
      touchTarget="large"
      aria-pressed={selected}
      className={styles.chip}
      onClick={() => onChoose(favorite)}
      onContextMenu={handleContextMenu}
      title={favorite.path}
      type="button"
      {...longPress}
    >
      {favorite.label}
    </Button>
  );
}

/**
 * The rename/remove menu of the favourites. It is returned as an element for
 * the caller to place outside its form: the menu's rename field is a form of
 * its own, and forms do not nest.
 */
export function useCockpitProjectFavoriteMenu(
  controller: CockpitProjectFavoritesController,
): {
  element: ReactNode;
  open: (
    favorite: CockpitProjectFavorite,
    anchor: CockpitSessionMenuAnchor,
  ) => void;
} {
  const { t } = useI18n();
  const [menu, setMenu] = useState<{
    favorite: CockpitProjectFavorite;
    anchor: CockpitSessionMenuAnchor;
  } | null>(null);
  const close = useCallback(() => setMenu(null), []);
  const open = useCallback(
    (favorite: CockpitProjectFavorite, anchor: CockpitSessionMenuAnchor) =>
      setMenu({ favorite, anchor }),
    [],
  );
  const { save, saving } = controller;
  const element = menu ? (
    <CockpitSessionMenu
      anchor={menu.anchor}
      busy={saving}
      confirmArchive={false}
      copy={{
        ariaLabel: t("cockpitProjectFavoriteMenuAria", {
          name: menu.favorite.label,
        }),
        renameInput: t("cockpitProjectFavoriteRenameInput"),
        renameError: t("cockpitProjectFavoritesSaveError"),
        archive: t("cockpitProjectFavoriteRemove"),
        archiveError: t("cockpitProjectFavoritesSaveError"),
      }}
      key={menu.favorite.path}
      onArchive={() =>
        save((current) => removeFavorite(current, menu.favorite.path))
      }
      onClose={close}
      onRename={(label) =>
        save((current) => renameFavorite(current, menu.favorite.path, label))
      }
      onTogglePin={() => {}}
      open
      pinned={false}
      sessionTitle={menu.favorite.label}
      showPin={false}
    />
  ) : null;
  return { element, open };
}

export interface CockpitProjectFavoritesProps {
  controller: CockpitProjectFavoritesController;
  /** The folder the form currently starts in, to mark its favourite. */
  currentPath: string | null;
  onChoose: (favorite: CockpitProjectFavorite) => void;
  onOpenMenu: (
    favorite: CockpitProjectFavorite,
    anchor: CockpitSessionMenuAnchor,
  ) => void;
}

/**
 * One click on a favourite picks its folder; right click, the context-menu
 * key or a long press renames or removes it (Joscha 30.09.2026).
 */
export function CockpitProjectFavorites({
  controller,
  currentPath,
  onChoose,
  onOpenMenu,
}: CockpitProjectFavoritesProps) {
  const { t } = useI18n();
  const currentKey = currentPath ? folderKey(currentPath) : null;
  const { favorites, failed } = controller;

  if (favorites.length === 0 && !failed) return null;
  return (
    <div className={styles.field}>
      {favorites.length > 0 && (
        <div
          aria-label={t("cockpitProjectFavoritesTitle")}
          className={styles.chips}
          role="group"
        >
          <svg className={styles.star} viewBox="0 0 24 24" aria-hidden="true">
            <path d="m12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9L12 3Z" />
          </svg>
          {favorites.map((favorite) => (
            <FavoriteChip
              favorite={favorite}
              key={favorite.path}
              onChoose={onChoose}
              onOpenMenu={onOpenMenu}
              selected={folderKey(favorite.path) === currentKey}
            />
          ))}
        </div>
      )}
      {failed && (
        <p className={styles.error} role="status">
          {t("cockpitProjectFavoritesSaveError")}
        </p>
      )}
    </div>
  );
}
