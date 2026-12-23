import featured from "../../../data/featured-keywords.json";
import { cleanKeyword } from "./reel-keywords";

/**
 * The keywords the site puts forward, from `data/featured-keywords.json`: each one is a
 * row of new videos on Discover and a topic on the reels page. Entries that cannot be
 * used as a keyword are skipped.
 */
const MAX_KEYWORDS = 12;

export const FEATURED_KEYWORDS: readonly string[] = [
  ...new Map(
    featured.keywords
      .map((keyword) => cleanKeyword(String(keyword)))
      .filter(Boolean)
      .map((keyword) => [keyword.toLowerCase(), keyword]),
  ).values(),
].slice(0, MAX_KEYWORDS);

/** Videos per row on Discover. */
export const KEYWORD_ROW_SIZE = Math.min(Math.max(Math.round(Number(featured.perRow)) || 10, 4), 20);

/** `/reels/?k=shower` plays only clips about that keyword. */
export const REELS_KEYWORD_PARAM = "k";

export function reelsKeywordHref(keyword: string): string {
  return `/reels/?${REELS_KEYWORD_PARAM}=${encodeURIComponent(keyword.toLowerCase())}`;
}
