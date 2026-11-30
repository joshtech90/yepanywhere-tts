import { useMemo } from "react";
import { useParams } from "react-router-dom";
import { Button, IconButton } from "../components/ui/Button";
import { TextInput } from "../components/ui/Field";
import { useI18n } from "../i18n";
import { CockpitSessionRow } from "./CockpitSessionRow";
import { filterCockpitCatalog, type CockpitCatalogView } from "./core/catalog";
import { splitCockpitFavorites } from "./core/catalogSections";
import { createCockpitNavigation } from "./core/navigation";
import { containCockpitLocalEscape } from "./core/shortcuts";
import styles from "./CockpitCatalog.module.css";
import type { CockpitOrganizationController } from "./useCockpitOrganization";
import { useCockpitSessionMenu } from "./useCockpitSessionMenu";

export interface CockpitCatalogProps {
  basePath: string;
  catalog: CockpitCatalogView;
  error: Error | null;
  hasMore: boolean;
  loading: boolean;
  organization: CockpitOrganizationController;
  query: string;
  onLoadMore: () => Promise<void>;
  onQueryChange: (query: string) => void;
}

function SearchIcon() {
  return (
    <svg className={styles.searchIcon} viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="10.5" cy="10.5" r="6" />
      <path d="m15 15 4.5 4.5" />
    </svg>
  );
}

function StarIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m12 3 2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.8-5.2 2.8 1-5.8-4.3-4.1 5.9-.9L12 3Z" />
    </svg>
  );
}

export function CockpitCatalog({
  basePath,
  catalog,
  error,
  hasMore,
  loading,
  organization,
  query,
  onLoadMore,
  onQueryChange,
}: CockpitCatalogProps) {
  const { t } = useI18n();
  const navigation = createCockpitNavigation(basePath);
  const menu = useCockpitSessionMenu(organization);
  const { sessionId: openSessionId } = useParams<{ sessionId: string }>();
  const visibleCatalog = useMemo(
    () => filterCockpitCatalog(catalog, query),
    [catalog, query],
  );
  const sections = useMemo(
    () => splitCockpitFavorites(visibleCatalog),
    [visibleCatalog],
  );
  const isEmpty =
    sections.favorites.length === 0 && sections.others.length === 0;
  const sessionHref = (projectId: string | null, sessionId: string) =>
    projectId ? navigation.session(projectId, sessionId) : navigation.sessions;

  return (
    <section className={styles.root} aria-label={t("cockpitCatalogAria")}>
      <div className={styles.search}>
        <TextInput
          aria-label={t("cockpitSearchLabel")}
          className={styles.searchField}
          hideNativeSearchClear
          leading={<SearchIcon />}
          onChange={(event) => onQueryChange(event.currentTarget.value)}
          onKeyDown={(event) => {
            // Escape belongs to the filter here, never to the page's Stop
            // shortcut for the session open beside the list: it clears the
            // filter, then leaves the field (a drawer closes on the next).
            if (!containCockpitLocalEscape(event)) return;
            if (query) onQueryChange("");
            else event.currentTarget.blur();
          }}
          placeholder={t("cockpitSearchPlaceholder")}
          touchTarget="large"
          trailing={
            query ? (
              <IconButton
                label={t("cockpitClearSearch")}
                onClick={() => onQueryChange("")}
                size="small"
                touchTarget="large"
              >
                ×
              </IconButton>
            ) : null
          }
          type="search"
          value={query}
        />
      </div>

      {organization.pinError && (
        <p className={styles.catalogError} role="status">
          {t("cockpitPinUnavailable")}
        </p>
      )}
      {error && (
        <p className={styles.catalogError} role="status">
          {t("cockpitCatalogError")}
        </p>
      )}

      <div className={styles.projectList}>
        {isEmpty && !loading && (
          <p className={styles.emptyMessage}>
            {query ? t("cockpitCatalogNoMatches") : t("cockpitCatalogEmpty")}
          </p>
        )}

        {sections.favorites.length > 0 && (
          <section
            aria-labelledby="cockpit-favorites-title"
            className={styles.favorites}
          >
            <h2 className={styles.sectionTitle} id="cockpit-favorites-title">
              <StarIcon />
              <span>{t("cockpitFavoritesTitle")}</span>
            </h2>
            <ul className={styles.sessionList}>
              {sections.favorites.map(({ session, projectName }) => (
                <li key={session.key}>
                  <CockpitSessionRow
                    active={session.id === openSessionId}
                    href={sessionHref(session.projectId, session.id)}
                    onOpenMenu={menu.open}
                    projectName={projectName || undefined}
                    session={session}
                  />
                </li>
              ))}
            </ul>
          </section>
        )}

        {sections.others.length > 0 && (
          <ul
            aria-label={t("cockpitSessionsViewTitle")}
            className={styles.sessionList}
          >
            {sections.others.map(({ session, projectName }) => (
              <li key={session.key}>
                <CockpitSessionRow
                  active={session.id === openSessionId}
                  href={sessionHref(session.projectId, session.id)}
                  onOpenMenu={menu.open}
                  projectName={projectName || undefined}
                  session={session}
                />
              </li>
            ))}
          </ul>
        )}

        {/* At the end of the list, so it never takes height from the rows. */}
        {hasMore && (
          <div className={styles.coverage}>
            <p>
              {t(
                catalog.sessionCount === 1
                  ? "cockpitCatalogCoverageOne"
                  : "cockpitCatalogCoverage",
                { count: catalog.sessionCount },
              )}
            </p>
            <Button
              className={styles.loadMore}
              disabled={loading}
              onClick={() => void onLoadMore()}
              size="small"
              touchTarget="large"
              variant="outline"
            >
              {t("cockpitCatalogLoadMore")}
            </Button>
          </div>
        )}
      </div>

      {menu.element}
    </section>
  );
}
