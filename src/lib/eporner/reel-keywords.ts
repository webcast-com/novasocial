import type { EpornerCategory } from "./types";

/**
 * Keyword extraction for the reels page.
 *
 * The provider tags every listing with a comma/pipe separated keyword string
 * plus up to a few category links. The reels feed turns those into hashtags on
 * each clip and into one large, linkable keyword cloud under the player, so the
 * page exposes the catalogue's long tail instead of only two category names.
 */

/** Either a raw catalogue listing or an already-split reel payload. */
export interface ReelKeywordSource {
  keywords?: string | string[];
  categories?: ReadonlyArray<{ name: string; slug?: string }>;
}

export interface ReelKeyword {
  /** Display label, e.g. `Amateur` or `outdoor`. */
  label: string;
  /** Category slug when the keyword is also a permanent catalogue category. */
  slug: string | null;
  /** Number of clips in the feed carrying the keyword. */
  count: number;
}

/** Provider keywords are separated by commas, semicolons or pipes. */
const KEYWORD_SPLIT = /[,;|]/;
const MAX_KEYWORD_LENGTH = 32;
const MIN_KEYWORD_LENGTH = 2;
/** Never publish the provider's excluded category as a keyword. */
const EXCLUDED_KEYWORDS = new Set(["teen", "teens"]);
/** Junk the provider occasionally leaves in the keyword field. */
const IGNORED_KEYWORDS = new Set(["all", "video", "videos", "hd", "new", "xxx"]);

function normalize(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** A keyword is usable when it is short, textual and not on a block list. */
function usableKeyword(value: string): boolean {
  const label = normalize(value);
  if (label.length < MIN_KEYWORD_LENGTH || label.length > MAX_KEYWORD_LENGTH) return false;
  const lower = label.toLowerCase();
  if (EXCLUDED_KEYWORDS.has(lower) || IGNORED_KEYWORDS.has(lower)) return false;
  if (!/[a-z]/i.test(label)) return false;
  return true;
}

/** Split a provider keyword string into de-duplicated display labels. */
export function splitVideoKeywords(value: string, limit = 4): string[] {
  if (typeof value !== "string" || !value.trim()) return [];
  const seen = new Set<string>();
  const output: string[] = [];
  for (const part of value.split(KEYWORD_SPLIT)) {
    const label = normalize(part);
    if (!usableKeyword(label)) continue;
    const key = label.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    output.push(label);
    if (output.length >= limit) break;
  }
  return output;
}

/**
 * Rank the keywords carried by a set of clips: provider keywords and category
 * names merged, counted once per clip, most common first. Category names keep
 * their permanent slug so the cloud can link to the real category pages.
 */
export function collectReelKeywords(
  videos: ReadonlyArray<ReelKeywordSource>,
  categories: ReadonlyArray<Pick<EpornerCategory, "name" | "slug">> = [],
  limit = 72,
): ReelKeyword[] {
  const categorySlugs = new Map<string, string>();
  for (const category of categories) {
    if (!category?.name || !category?.slug) continue;
    categorySlugs.set(category.name.trim().toLowerCase(), category.slug);
  }

  const tally = new Map<string, { label: string; slug: string | null; count: number }>();
  const add = (rawLabel: string, slug: string | null) => {
    if (!usableKeyword(rawLabel)) return;
    const label = normalize(rawLabel);
    const key = label.toLowerCase();
    const entry = tally.get(key);
    if (entry) {
      entry.count += 1;
      if (!entry.slug && slug) entry.slug = slug;
      return;
    }
    tally.set(key, { label, slug: slug ?? categorySlugs.get(key) ?? null, count: 1 });
  };

  for (const video of videos) {
    const seen = new Set<string>();
    for (const category of video.categories ?? []) {
      const name = normalize(category?.name ?? "");
      if (!name || seen.has(name.toLowerCase())) continue;
      seen.add(name.toLowerCase());
      add(name, category.slug || null);
    }
    const rawKeywords = Array.isArray(video.keywords)
      ? video.keywords.filter((keyword) => usableKeyword(String(keyword))).slice(0, 12)
      : splitVideoKeywords(String(video.keywords ?? ""), 12);
    for (const keyword of rawKeywords) {
      const key = normalize(String(keyword));
      if (!key || seen.has(key.toLowerCase())) continue;
      seen.add(key.toLowerCase());
      add(key, null);
    }
  }

  return [...tally.values()]
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
    .slice(0, Math.max(0, limit))
    .map(({ label, slug, count }) => ({ label, slug, count }));
}

/** Public search URL for a keyword that has no permanent category page. */
export function keywordSearchHref(label: string): string {
  return `/discover/?q=${encodeURIComponent(label)}`;
}
