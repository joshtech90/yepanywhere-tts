import { Button } from "../components/ui/Button";
import type { CockpitProjectFavorite } from "@yep-anywhere/shared";
import {
  type DragEvent,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useRef,
  useState,
} from "react";
import { api } from "../api/client";
import { useServerSettings } from "../hooks/useServerSettings";
import { useI18n } from "../i18n";
import { PcIcon } from "./pocketclot/PcIcon";
import { CockpitSessionMenu } from "./CockpitSessionMenu";
import type { CockpitSessionMenuAnchor } from "./CockpitSessionRow";
import {
  folderKey,
  moveFavorite,
  moveFavoriteBy,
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
 * Changes from this page run one after another, even across a reopened
 * "Neue Sitzung" form, so a quick reorder cannot overwrite a pending
 * addition with the list both read before it was saved.
 */
let favoriteSaveQueue: Promise<unknown> = Promise.resolve();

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
  const pendingRef = useRef(0);
  const save = useCallback(
    (change: CockpitProjectFavoritesChange) => {
      pendingRef.current += 1;
      setSaving(true);
      setFailed(false);
      const run = favoriteSaveQueue
        .then(async () => {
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
          }
        })
        .finally(() => {
          pendingRef.current -= 1;
          if (pendingRef.current === 0) setSaving(false);
        });
      favoriteSaveQueue = run;
      return run;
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
  drag: FavoriteDrag;
}

/** Desktop reordering by dragging one favourite onto another's place. */
interface FavoriteDrag {
  enabled: boolean;
  start: (path: string) => void;
  over: (path: string) => void;
  leave: (path: string) => void;
  drop: (path: string) => void;
  end: () => void;
}

const FAVORITE_DRAG_TYPE = "application/x-yep-cockpit-favorite";

function isFavoriteDrag(event: DragEvent<HTMLElement>) {
  return Array.from(event.dataTransfer?.types ?? []).includes(
    FAVORITE_DRAG_TYPE,
  );
}

function FavoriteChip({
  favorite,
  selected,
  onChoose,
  onOpenMenu,
  drag,
}: FavoriteChipProps) {
  const longPress = useCockpitLongPress((point) => onOpenMenu(favorite, point));
  // Touch keeps long press for the menu; only a mouse or pen drags.
  const pointerTypeRef = useRef("mouse");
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
      onPointerDown={(event) => {
        pointerTypeRef.current = event.pointerType;
        longPress.onPointerDown(event);
      }}
      {...(drag.enabled && {
        draggable: true,
        onDragStart: (event: DragEvent<HTMLButtonElement>) => {
          if (pointerTypeRef.current === "touch") {
            event.preventDefault();
            return;
          }
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(FAVORITE_DRAG_TYPE, favorite.path);
          drag.start(favorite.path);
        },
        onDragOver: (event: DragEvent<HTMLButtonElement>) => {
          if (!isFavoriteDrag(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = "move";
          drag.over(favorite.path);
        },
        onDragLeave: (event: DragEvent<HTMLButtonElement>) => {
          const next = event.relatedTarget;
          if (next instanceof Node && event.currentTarget.contains(next)) {
            return;
          }
          drag.leave(favorite.path);
        },
        onDrop: (event: DragEvent<HTMLButtonElement>) => {
          if (!isFavoriteDrag(event)) return;
          event.preventDefault();
          drag.drop(favorite.path);
        },
        onDragEnd: drag.end,
      })}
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
  const { favorites, save, saving } = controller;
  const index = menu
    ? favorites.findIndex(
        (favorite) =>
          folderKey(favorite.path) === folderKey(menu.favorite.path),
      )
    : -1;
  // The neighbour is looked up in the list being saved, not the one shown.
  const moveBy = (step: -1 | 1) => () => {
    if (!menu) return;
    const path = menu.favorite.path;
    void save((current) => moveFavoriteBy(current, path, step));
  };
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
      actions={[
        {
          id: "earlier",
          icon: <PcIcon name="arrow-back" />,
          label: t("cockpitProjectFavoriteMoveEarlier"),
          disabled: index <= 0,
          onSelect: moveBy(-1),
        },
        {
          id: "later",
          icon: (
            <span className={styles.mirrored}>
              <PcIcon name="arrow-back" />
            </span>
          ),
          label: t("cockpitProjectFavoriteMoveLater"),
          disabled: index < 0 || index >= favorites.length - 1,
          onSelect: moveBy(1),
        },
      ]}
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

function hasFinePointerAvailable() {
  return (
    typeof window !== "undefined" &&
    window.matchMedia?.("(any-pointer: fine)").matches === true
  );
}

/**
 * One click on a favourite picks its folder; right click, the context-menu
 * key or a long press moves, renames or removes it (Joscha 30.09.2026,
 * moving 03.12.2026). With a mouse a favourite can also be dragged onto
 * another's place.
 */
export function CockpitProjectFavorites({
  controller,
  currentPath,
  onChoose,
  onOpenMenu,
}: CockpitProjectFavoritesProps) {
  const { t } = useI18n();
  const currentKey = currentPath ? folderKey(currentPath) : null;
  const { favorites, failed, save } = controller;
  const [draggedPath, setDraggedPath] = useState<string | null>(null);
  const [targetPath, setTargetPath] = useState<string | null>(null);
  const endDrag = useCallback(() => {
    setDraggedPath(null);
    setTargetPath(null);
  }, []);
  const drag: FavoriteDrag = {
    // A long press already opens the menu on touch screens; the menu moves
    // favourites there, and dragging stays with mouse and trackpad.
    enabled: favorites.length > 1 && hasFinePointerAvailable(),
    start: setDraggedPath,
    over: setTargetPath,
    leave: (path) =>
      setTargetPath((current) => (current === path ? null : current)),
    drop: (path) => {
      const moved = draggedPath;
      endDrag();
      if (moved && moved !== path) {
        void save((current) => moveFavorite(current, moved, path));
      }
    },
    end: endDrag,
  };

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
            // The slot shows where a dragged favourite lands.
            <span
              className={styles.slot}
              data-dragging={draggedPath === favorite.path || undefined}
              data-drop-target={
                (draggedPath !== null &&
                  targetPath === favorite.path &&
                  draggedPath !== favorite.path) ||
                undefined
              }
              key={favorite.path}
            >
              <FavoriteChip
                drag={drag}
                favorite={favorite}
                onChoose={onChoose}
                onOpenMenu={onOpenMenu}
                selected={folderKey(favorite.path) === currentKey}
              />
            </span>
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
