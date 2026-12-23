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

/**
 * Titles and tags are the uploaders' own words, and some of the provider's most viewed
 * short clips are described as school pupils, rape or leaked private videos. The lists
 * below keep those out, in the languages such listings often use and without accents.
 * They read words only: they cannot judge the video itself.
 */

/** A minor, or rape: never on the reels page, whatever the feed. */
const ABUSE_WORDS = [
  /\b1[0-7][ ,-]*(?:yo\b|y\/o|years?[ ,-]*old|anos\b|ans\b|jahre|tahun)/,
  /\b(?:pre-?|thir|four|fif|six|seven)teen|\bchild|\bkids?\b|school|\bunder-?age|\bminors?\b|\badolescen|\bjailbait|\bloli|\bshota|\bjk\b/,
  // Indonesian, Malay
  /\babg\b|\bsm[apk]\b|\besema|\bsekolah|\bsisw[ai]|\bmurid|\bpelajar|\bremaja|\bboc(?:il|ah)\b|\bbawah umur/,
  // Spanish, Portuguese, Tagalog
  /\bmenor(?:es)?\b|\bcolegial|\bsecundaria|\bquinceaner|\bcrianca|\bdalagita|\b[sj]hs\b/,
  // French, German, Italian, Turkish, Vietnamese
  /\bmineure?s?\b|\blyceen|\bcollegien|\becolier|\bados?\b|\bminderjahrig|\bschul(?:e|ma)|\bminorenn|\bliceal|\bliseli|\b(?:hoc|nu) sinh/,
  /школьни|малолет|несовершеннолет|подрост|未成年|幼女|小学|中学|初中|高中|高校生|女子[高校]|ロリ|萝莉|미성년|여고|고딩|중딩|นักเรียน|เด็ก|قاصر|طفل|مراهق/,
  /\brap(?:e[ds]?|ing|ists?)\b|\bmolest|\bnon-?consen|\bagainst (?:her|his) will|perkosa|rudapaksa|\brogol|\bbalatkar|\b[jz]abardasti/,
  /\bviol(?:ee?|ad[ao]s?|acion)?\b|\bestupr|\bstupr|vergewaltig|\btecavuz|изнасил|レイプ|強姦|强奸|강간|اغتصاب/,
];

/** Barely 18, forced, or leaked and secretly filmed: the site does not put these forward
 *  itself, in a keyword row, on a keyword page, as a reels topic or in the keyword list. */
const UNFIT_WORDS = [
  /\b(?:eigh|nine)?teen|\b1[89][ ,-]*(?:yo\b|y\/o|years?\b|anos\b|ans\b|jahre|tahun|th birthday)|\byoung|\byouth|\bbarely legal|\bjove[nm]|\bnovinha|\bninfeta|\bjeune|少女/,
  /\bleak(?:s|ed)?\b|\bs[ck]andal|\bviral|\bhidden[ ,-]*cam|\bspy|\bvoyeur|\bcandid\b|\bupskirt|\bmms\b/,
  /\bforc(?:ed|ing|eful)|\bblackmail|\bdrugged|\bdrunk|\basleep\b|\bsleeping\b|\bpassed out\b|\bunconscious/,
  // Indonesian: "anak" is a child, "adik" a younger brother or sister, "paksa" force.
  /\bngintip|\bbocor|\b(?:di|ter)sebar|\banak\b|\badik|\b(?:di)?paksa/,
  /\bfiltrad|\bvaz(?:ad|ou)|слив|скрыт|盗撮|偷拍|몰카|유출/,
  /\bdeep ?fake|\bface ?swap|\bincest/,
  // The leaked tapes of Baltasar Ebang Engonga, whose titles rarely say "leaked".
  /\bebang\b|\bengonga\b/,
];

interface ListingText {
  title: string;
  keywords?: string;
  categories?: ReadonlyArray<{ name: string }>;
}

/** Lower case, without accents. */
function plain(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").normalize("NFC");
}

function says(words: readonly RegExp[], { title, keywords, categories = [] }: ListingText): boolean {
  const text = plain([title, keywords, ...categories.map((category) => category?.name)].join(" "));
  return words.some((word) => word.test(text));
}

/** True when a listing is worded as showing a minor or rape. */
export function describesAbuse(listing: ListingText): boolean {
  return says(ABUSE_WORDS, listing);
}

/** True when the site should not put a listing forward in a keyword row, page or topic. */
export function unfitToFeature(listing: ListingText): boolean {
  return describesAbuse(listing) || says(UNFIT_WORDS, listing);
}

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
  if (unfitToFeature({ title: lower }) || IGNORED_KEYWORDS.has(lower)) return false;
  if (!/[a-z]/i.test(label)) return false;
  return true;
}

/** Tidy a keyword from the settings file, a tag or a link; "" when unusable. */
export function cleanKeyword(value: string): string {
  const label = normalize(value);
  return usableKeyword(label) ? label : "";
}

/** A word without its ending: "nurs" for both "nurse" and "nurses". */
function stem(word: string): string {
  return word.replace(/^(.{4,})es?$|^(.{2,}[^s])s$/, "$1$2");
}

/** Finds a word with its usual endings: "dance" in "dancing", "oil" in "oiled". A short
 *  word gets fewer of them, or "car" would find "care". */
function wordPattern(word: string): RegExp {
  const start = stem(word);
  return new RegExp(`\\b${start}(?:${start.length > 3 ? "e|es|s|ed|er|ers|ing|y" : "s|ed|y"})?\\b`);
}

/** The address of a keyword: `High heels` becomes `high-heels`. */
export function keywordSlug(keyword: string): string {
  return plain(keyword).replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

/** The same for "Nurse" and "Nurses", or "Step mom" and "Stepmom", which need only one page. */
export function keywordKey(keyword: string): string {
  return keywordSlug(keyword).split("-").map(stem).join("");
}

/** An AI video can show a real person who never agreed to it, and its words do not tell. */
function madeByAi({ keywords, categories = [] }: ListingText): boolean {
  return /(?:^|,)\s*ai\s*(?:,|$)/i.test([keywords, ...categories.map((category) => category?.name)].join(","));
}

/**
 * The listings worth showing on a keyword's page, in the order they came. The provider's
 * search also returns videos that never mention the word, so only those that do are kept:
 * first the ones with it in the title, then the ones tagged with it. Uploads that repeat
 * an earlier title are copies.
 */
export function pickForKeyword<T extends ListingText>(listings: readonly T[], keyword: string): T[] {
  const patterns = keywordSlug(keyword).split("-").map(wordPattern);
  const mentions = (text: string | undefined) => patterns.every((pattern) => pattern.test(plain(`${text ?? ""}`)));
  const titles = new Set<string>();
  const inTitle: T[] = [];
  const inTags: T[] = [];
  for (const listing of listings) {
    const title = plain(`${listing.title ?? ""}`).replace(/[^\p{L}\p{N}]+/gu, " ").trim();
    const matches = mentions(listing.title) ? inTitle : mentions(listing.keywords) ? inTags : null;
    if (!matches || titles.has(title) || unfitToFeature(listing) || madeByAi(listing)) continue;
    titles.add(title);
    matches.push(listing);
  }
  return [...inTitle, ...inTags];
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
