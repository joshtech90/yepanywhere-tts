import type { SessionContentMatch } from "@yep-anywhere/shared";
import type { GlobalSessionItem } from "../../api/globalSessionItem";
import {
  titleMatches,
  type SearchField,
  type SearchMatch,
} from "../../components/session-search/model";

export interface CockpitSearchResult {
  session: GlobalSessionItem;
  matches: SearchMatch[];
  titleMatched: boolean;
}

export interface CreateCockpitSearchResultsInput {
  sessions: readonly GlobalSessionItem[];
  query: string;
  fields: readonly SearchField[];
  contentMatches: ReadonlyMap<string, readonly SessionContentMatch[]>;
  discoveryOrder: Map<string, number>;
}

/**
 * Project the existing All Sessions title/content matches into stable Cockpit
 * session groups. The caller owns one discovery map per source and needle, so
 * later catalog pages and live matches append without moving rows already read.
 */
export function createCockpitSearchResults({
  sessions,
  query,
  fields,
  contentMatches,
  discoveryOrder,
}: CreateCockpitSearchResultsInput): CockpitSearchResult[] {
  const needle = query.trim();
  if (!needle) return [];

  const searchTitle = fields.includes("title");
  const results = sessions.flatMap((session) => {
    const title = searchTitle ? titleMatches(session, query) : [];
    if (searchTitle && session.id === needle && title.length === 0) {
      title.push({
        id: "title",
        role: "title",
        fullText: session.id,
        preview: session.id,
      });
    }
    const turns = contentMatches.get(session.id) ?? [];
    const matches: SearchMatch[] = [...title, ...turns];
    if (matches.length === 0) return [];
    if (!discoveryOrder.has(session.id)) {
      discoveryOrder.set(session.id, discoveryOrder.size);
    }
    return [
      {
        session,
        matches,
        titleMatched: title.length > 0,
      },
    ];
  });

  return results.sort(
    (left, right) =>
      discoveryOrder.get(left.session.id)! -
      discoveryOrder.get(right.session.id)!,
  );
}
