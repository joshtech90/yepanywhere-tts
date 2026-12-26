import { useId, useMemo } from "react";
import { useParams } from "react-router-dom";
import { Button } from "../components/ui/Button";
import { useI18n } from "../i18n";
import { CockpitSessionRow } from "./CockpitSessionRow";
import type { CockpitCatalogView } from "./core/catalog";
import { splitCockpitFavorites } from "./core/catalogSections";
import { createCockpitNavigation } from "./core/navigation";
import styles from "./CockpitCatalog.module.css";
import type { CockpitOrganizationController } from "./useCockpitOrganization";
import { useCockpitSessionMenu } from "./useCockpitSessionMenu";

export interface CockpitCatalogProps {
  /** Keys of sessions the same screen lists above, such as under "Jetzt". */
  alreadyShown?: ReadonlySet<string>;
  basePath: string;
  catalog: CockpitCatalogView;
  error: Error | null;
  hasMore: boolean;
  loading: boolean;
  organization: CockpitOrganizationController;
  onLoadMore: () => Promise<void>;
}

export function CockpitCatalog({
  alreadyShown,
  basePath,
  catalog,
  error,
  hasMore,
  loading,
  organization,
  onLoadMore,
}: CockpitCatalogProps) {
  const { t } = useI18n();
  const navigation = createCockpitNavigation(basePath);
  const menu = useCockpitSessionMenu(organization);
  const { sessionId: openSessionId } = useParams<{ sessionId: string }>();
  const favoritesTitleId = useId();
  const recentTitleId = useId();
  const sections = useMemo(
    () => splitCockpitFavorites(catalog, alreadyShown),
    [alreadyShown, catalog],
  );
  const isEmpty = catalog.projects.every(({ sessions }) => !sessions.length);
  const sessionHref = (projectId: string | null, sessionId: string) =>
    projectId ? navigation.session(projectId, sessionId) : navigation.sessions;

  return (
    <section className={styles.root} aria-label={t("cockpitCatalogAria")}>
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
          <p className={styles.emptyMessage}>{t("cockpitCatalogEmpty")}</p>
        )}

        {sections.favorites.length > 0 && (
          <section
            aria-labelledby={favoritesTitleId}
            className={styles.favorites}
          >
            <h2 className={styles.sectionTitle} id={favoritesTitleId}>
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
          <section aria-labelledby={recentTitleId}>
            <h2 className={styles.sectionTitle} id={recentTitleId}>
              {t("cockpitRecentSessions")}
            </h2>
            <ul className={styles.sessionList}>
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
          </section>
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
