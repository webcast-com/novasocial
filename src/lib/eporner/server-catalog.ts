import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { getEpornerCategories } from "./category-catalog";
import { getEpornerPerformers } from "./performer-catalog";
import { describesAbuse } from "./reel-keywords";
import type { EpornerCategory, EpornerPornstar, EpornerPornstarRef, EpornerThumbnail, EpornerVideo } from "./types";

/** Build-time only catalog loader. The ignored manifest is written before
 * `next build`; server components read it with fs, never the browser bundle. */

export interface StaticCategoryPage {
  page: number;
  videos: EpornerVideo[];
}

export interface StaticCategory extends EpornerCategory {
  count: number;
  totalCount: number;
  pages: StaticCategoryPage[];
  videos: EpornerVideo[];
}

export interface StaticPerformerProfile extends EpornerPornstar {
  listings: EpornerVideo[];
  topics: Array<{ name: string; slug?: string; count: number }>;
}

/** A page about one word of `pages` in data/featured-keywords.json. */
export interface StaticKeywordPage {
  name: string;
  slug: string;
  /** Videos about it on Eporner; `videos` holds the ones picked for the page. */
  totalCount: number;
  videos: EpornerVideo[];
}

export interface StaticCatalog {
  generatedAt: string | null;
  videos: EpornerVideo[];
  categories: StaticCategory[];
  performers: EpornerPornstar[];
  performerProfiles: StaticPerformerProfile[];
  sorts: Record<string, EpornerVideo[]>;
  keywordPages: StaticKeywordPage[];
  homeListings: EpornerVideo[];
}

interface RawCategoryPage {
  page?: unknown;
  videoIds?: unknown;
  videos?: unknown;
}

interface RawCategory {
  id?: unknown;
  name?: unknown;
  slug?: unknown;
  url?: unknown;
  count?: unknown;
  totalCount?: unknown;
  pages?: unknown;
}

interface RawProfile extends Partial<EpornerPornstar> {
  listingIds?: unknown;
  listings?: unknown;
  topics?: unknown;
}

interface RawManifest {
  generatedAt?: unknown;
  videos?: unknown;
  categories?: unknown;
  performers?: unknown;
  performerProfiles?: unknown;
  sorts?: unknown;
  keywordPages?: unknown;
  homeListingIds?: unknown;
}

const VIDEO_ID = /^[A-Za-z0-9]{11}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXCLUDED_CATEGORIES = new Set(["teens", "teen"]);
const SORT_ORDERS = new Set(["latest", "longest", "shortest", "top-rated", "most-popular", "top-weekly", "top-monthly"]);
let cached: StaticCatalog | null = null;

function readJson(filePath: string): unknown {
  try {
    if (!existsSync(filePath)) return null;
    return JSON.parse(readFileSync(filePath, "utf8"));
  } catch {
    return null;
  }
}

function isEpornerUrl(value: unknown, pathname: RegExp): value is string {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:"
      && !url.username && !url.password
      && (url.hostname === "eporner.com" || url.hostname.endsWith(".eporner.com"))
      && pathname.test(url.pathname);
  } catch {
    return false;
  }
}

function nonNegative(value: unknown, fallback = 0): number {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : fallback;
}

function validVideo(value: unknown): value is EpornerVideo {
  if (!value || typeof value !== "object") return false;
  const video = value as Partial<EpornerVideo>;
  if (typeof video.id !== "string" || !VIDEO_ID.test(video.id)) return false;
  if (typeof video.title !== "string" || !video.title.trim()) return false;
  if (!isEpornerUrl(video.url, new RegExp(`^/(?:video-${video.id}|video/${video.id})(?:/|$)`))) return false;
  if (!isEpornerUrl(video.embed, new RegExp(`^/embed/${video.id}/?$`))) return false;
  return typeof video.keywords === "string"
    && typeof video.views === "number" && Number.isFinite(video.views) && video.views >= 0
    && typeof video.rate === "string"
    && typeof video.added === "string"
    && typeof video.length_sec === "number" && Number.isFinite(video.length_sec) && video.length_sec >= 0
    && typeof video.length_min === "string";
}

function validThumbnail(value: unknown): value is EpornerThumbnail {
  if (!value || typeof value !== "object") return false;
  const thumbnail = value as Partial<EpornerThumbnail>;
  return ["small", "medium", "big"].includes(thumbnail.size ?? "")
    && isEpornerUrl(thumbnail.src, /^\//)
    && Number.isFinite(thumbnail.width) && Number(thumbnail.width) >= 0
    && Number.isFinite(thumbnail.height) && Number(thumbnail.height) >= 0;
}

function validCategoryRef(value: unknown): EpornerCategory | null {
  if (!value || typeof value !== "object") return null;
  const category = value as Partial<EpornerCategory>;
  if (!Number.isInteger(category.id) || Number(category.id) < 0
    || typeof category.name !== "string" || !category.name.trim()
    || typeof category.slug !== "string" || !SLUG.test(category.slug)
    || EXCLUDED_CATEGORIES.has(category.slug)) return null;
  if (category.url !== undefined && !isEpornerUrl(category.url, /^\/cat\//)) return null;
  return { id: Number(category.id), name: category.name, slug: category.slug, url: category.url ?? "" };
}

function validCategory(value: unknown): value is EpornerCategory & { count?: number } {
  const category = validCategoryRef(value);
  return Boolean(category?.url);
}

function validPerformerRef(value: unknown): EpornerPornstarRef | null {
  if (!value || typeof value !== "object") return null;
  const performer = value as Partial<EpornerPornstar>;
  if (!Number.isInteger(performer.id) || Number(performer.id) <= 0
    || typeof performer.name !== "string" || !performer.name.trim()) return null;
  if (performer.url !== undefined && !isEpornerUrl(performer.url, /^\/pornstar\//)) return null;
  return {
    id: Number(performer.id),
    name: performer.name,
    url: performer.url ?? "",
  };
}

function validPerformer(value: unknown): value is EpornerPornstar {
  if (!value || typeof value !== "object") return false;
  const performer = value as Partial<EpornerPornstar>;
  return Number.isInteger(performer.id) && Number(performer.id) > 0
    && typeof performer.name === "string" && Boolean(performer.name.trim())
    && (performer.gender === "female" || performer.gender === "male")
    && Number.isInteger(performer.videos) && Number(performer.videos) >= 0
    && Number.isInteger(performer.photos) && Number(performer.photos) >= 0
    && isEpornerUrl(performer.url, /^\/pornstar\//);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function stringIds(value: unknown, allowed: Set<string>): string[] {
  if (!Array.isArray(value)) return [];
  return [...new Set(value.filter((id): id is string => typeof id === "string" && allowed.has(id)))];
}

/** Drop unsafe optional media and malformed nested links instead of passing
 * them through to a client component after consent. */
function sanitizeVideo(value: unknown): EpornerVideo | null {
  // A listing worded as a minor or rape is left out even if an older snapshot holds it.
  if (!validVideo(value) || describesAbuse(value)) return null;
  const { default_thumb: _thumb, thumbs: _thumbs, categories: _categories, pornstars: _performers, ...required } = value;
  const categories = Array.isArray(value.categories)
    ? value.categories.map(validCategoryRef).filter((category): category is EpornerCategory => Boolean(category))
    : [];
  const pornstars = Array.isArray(value.pornstars)
    ? value.pornstars.map(validPerformerRef).filter((performer): performer is EpornerPornstarRef => Boolean(performer?.url))
    : [];
  const thumbnail = validThumbnail(value.default_thumb) ? { ...value.default_thumb } : null;
  const thumbnails = Array.isArray(value.thumbs)
    ? value.thumbs.filter(validThumbnail).map((thumbnail) => ({ ...thumbnail }))
    : [];
  return {
    ...required,
    categories,
    pornstars,
    ...(thumbnail ? { default_thumb: thumbnail } : {}),
    ...(thumbnails.length ? { thumbs: thumbnails } : {}),
  };
}

function normalizeCategories(value: unknown, videos: EpornerVideo[]): StaticCategory[] {
  const byId = new Map(videos.map((video) => [video.id, video]));
  const output: StaticCategory[] = [];
  const seenSlugs = new Set<string>();
  const seenIds = new Set<number>();
  for (const raw of Array.isArray(value) ? value : []) {
    if (!validCategory(raw) || seenSlugs.has(raw.slug) || seenIds.has(raw.id)) continue;
    seenSlugs.add(raw.slug);
    seenIds.add(raw.id);
    const record = asRecord(raw);
    const pagesByNumber = new Map<number, StaticCategoryPage>();
    const pageRows = Array.isArray(record.pages) ? record.pages : [];
    for (const pageRow of pageRows) {
      const page = asRecord(pageRow);
      const pageNumber = Number(page.page);
      if (!Number.isInteger(pageNumber) || pageNumber < 1 || pagesByNumber.has(pageNumber)) continue;
      const rawIds = Array.isArray(page.videoIds)
        ? page.videoIds
        : Array.isArray(page.videos) ? page.videos.map((video) => asRecord(video).id) : [];
      const ids = stringIds(rawIds, new Set(byId.keys()));
      pagesByNumber.set(pageNumber, { page: pageNumber, videos: ids.map((id) => byId.get(id)!).filter(Boolean) });
    }
    const seenVideos = new Set<string>();
    const pages = [...pagesByNumber.values()].sort((a, b) => a.page - b.page).flatMap((page) => {
      page.videos = page.videos.filter((video) => {
        if (seenVideos.has(video.id)) return false;
        seenVideos.add(video.id);
        return true;
      });
      return page.page === 1 || page.videos.length ? [page] : [];
    });
    if (!pages.some((page) => page.page === 1)) pages.unshift({ page: 1, videos: [] });
    pages.sort((a, b) => a.page - b.page);
    const all = pages.flatMap((page) => page.videos);
    output.push({
      id: raw.id,
      name: raw.name,
      slug: raw.slug,
      url: raw.url,
      count: nonNegative(record.count),
      totalCount: nonNegative(record.totalCount, all.length),
      pages,
      videos: all,
    });
  }
  return output;
}

function normalizeProfiles(
  value: unknown,
  performers: EpornerPornstar[],
  videos: EpornerVideo[],
  categories: StaticCategory[],
): StaticPerformerProfile[] {
  const byId = new Map(videos.map((video) => [video.id, video]));
  const performerById = new Map(performers.map((performer) => [performer.id, performer]));
  const knownCategories = new Set(categories.map((category) => category.slug));
  const output: StaticPerformerProfile[] = [];
  const seen = new Set<number>();
  for (const raw of Array.isArray(value) ? value : []) {
    if (!validPerformer(raw)) continue;
    const performer = performerById.get(raw.id) || raw;
    if (seen.has(performer.id)) continue;
    const record = asRecord(raw);
    const ids = Array.isArray(record.listingIds)
      ? record.listingIds
      : Array.isArray(record.listings) ? record.listings.map((video) => asRecord(video).id) : [];
    const listings = stringIds(ids, new Set(byId.keys()))
      .map((id) => byId.get(id)!)
      .filter((video) => video.pornstars?.some((person) => Number(person.id) === performer.id))
      .slice(0, 12);
    if (!listings.length) continue;
    const topics = new Map<string, { name: string; slug?: string; count: number }>();
    if (Array.isArray(record.topics)) {
      for (const value of record.topics) {
        const topic = asRecord(value);
        if (typeof topic.name !== "string" || !topic.name.trim()) continue;
        const key = topic.name.trim().toLowerCase();
        const slug = typeof topic.slug === "string" && SLUG.test(topic.slug) && knownCategories.has(topic.slug) ? topic.slug : undefined;
        const current = topics.get(key) ?? { name: topic.name.trim(), ...(slug ? { slug } : {}), count: 0 };
        current.count += nonNegative(topic.count);
        topics.set(key, current);
      }
    }
    seen.add(performer.id);
    output.push({
      ...performer,
      listings,
      topics: [...topics.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 8),
    });
    if (output.length >= 6) break;
  }
  return output;
}

/** The build script already left out words with too few videos. */
function normalizeKeywordPages(value: unknown, byId: Map<string, EpornerVideo>): StaticKeywordPage[] {
  const pages = new Map<string, StaticKeywordPage>();
  for (const raw of Array.isArray(value) ? value : []) {
    const { name, slug, totalCount, videoIds } = asRecord(raw);
    if (typeof name !== "string" || !name.trim() || typeof slug !== "string" || !SLUG.test(slug)) continue;
    const videos = stringIds(videoIds, new Set(byId.keys())).map((id) => byId.get(id)!);
    if (videos.length) pages.set(slug, { name, slug, totalCount: nonNegative(totalCount, videos.length), videos });
  }
  return [...pages.values()];
}

function fallbackManifest(): RawManifest {
  const snapshot = asRecord(readJson(path.join(process.cwd(), ".generated/eporner-catalog-snapshot.json")));
  const related = asRecord(readJson(path.join(process.cwd(), ".generated/eporner-performer-snapshot.json")));
  const checkedCategories = asRecord(readJson(path.join(process.cwd(), "data/eporner-categories.json")));
  const checkedPerformers = asRecord(readJson(path.join(process.cwd(), "data/eporner-performers.json")));
  const profileListings = (Array.isArray(snapshot.performerProfiles) ? snapshot.performerProfiles : [])
    .flatMap((profile) => Array.isArray(asRecord(profile).listings) ? asRecord(profile).listings as unknown[] : []);
  const videos = [
    ...(Array.isArray(snapshot.listings) ? snapshot.listings : []),
    ...(Array.isArray(related.videos) ? related.videos : []),
    ...profileListings,
  ].map(sanitizeVideo).filter((video): video is EpornerVideo => Boolean(video));
  const categories = Array.isArray(snapshot.categories) && snapshot.categories.length ? snapshot.categories : checkedCategories.categories;
  const performers = Array.isArray(snapshot.directory) && snapshot.directory.length ? snapshot.directory : checkedPerformers.performers;
  const validVideos = videos;
  const categoryRows = (Array.isArray(categories) ? categories : []).filter(validCategory).map((category) => {
    const matches = validVideos.filter((video) => video.categories?.some((item) => item.slug === category.slug || Number(item.id) === Number(category.id)));
    const pages = [];
    for (let page = 1; page <= Math.max(1, Math.ceil(matches.length / 60)); page += 1) {
      pages.push({ page, videoIds: matches.slice((page - 1) * 60, page * 60).map((video) => video.id) });
    }
    return { ...category, pages, totalCount: matches.length };
  });
  const profiles = (Array.isArray(snapshot.performerProfiles) ? snapshot.performerProfiles : []).map((profile) => {
    const row = asRecord(profile);
    const listings = Array.isArray(row.listings) ? row.listings : [];
    return { ...row, listingIds: listings.map((video) => asRecord(video).id) };
  });
  return {
    generatedAt: typeof snapshot.generatedAt === "string" ? snapshot.generatedAt : null,
    videos: validVideos,
    categories: categoryRows,
    performers: Array.isArray(performers) ? performers : getEpornerPerformers(),
    performerProfiles: profiles,
    sorts: {},
    homeListingIds: validVideos.slice(0, 60).map((video) => video.id),
  };
}

function normalizeManifest(rawValue: unknown): StaticCatalog {
  const raw = asRecord(rawValue) as RawManifest;
  const videos: EpornerVideo[] = [];
  const seenVideos = new Set<string>();
  for (const value of Array.isArray(raw.videos) ? raw.videos : []) {
    const video = sanitizeVideo(value);
    if (!video || seenVideos.has(video.id)) continue;
    seenVideos.add(video.id);
    videos.push(video);
  }
  const performers: EpornerPornstar[] = [];
  const seenPerformers = new Set<number>();
  for (const value of Array.isArray(raw.performers) ? raw.performers : []) {
    if (!validPerformer(value) || seenPerformers.has(value.id)) continue;
    seenPerformers.add(value.id);
    performers.push(value);
    if (performers.length >= 100) break;
  }
  if (!performers.length) performers.push(...getEpornerPerformers().slice(0, 100));
  const categories = normalizeCategories(raw.categories, videos);
  if (!categories.length) {
    categories.push(...getEpornerCategories().filter((category) => !EXCLUDED_CATEGORIES.has(category.slug)).map((category) => ({
      ...category,
      count: 0,
      totalCount: 0,
      pages: [{ page: 1, videos: [] }],
      videos: [],
    })));
  }
  const byId = new Map(videos.map((video) => [video.id, video]));
  const sorts: Record<string, EpornerVideo[]> = {};
  for (const [order, value] of Object.entries(asRecord(raw.sorts))) {
    if (!SORT_ORDERS.has(order)) continue;
    sorts[order] = stringIds(value, new Set(byId.keys())).slice(0, 60).map((id) => byId.get(id)!).filter(Boolean);
  }
  const homeListings = stringIds(raw.homeListingIds, new Set(byId.keys())).slice(0, 60).map((id) => byId.get(id)!).filter(Boolean);
  return {
    generatedAt: typeof raw.generatedAt === "string" && Number.isFinite(Date.parse(raw.generatedAt)) ? raw.generatedAt : null,
    videos,
    categories,
    performers,
    performerProfiles: normalizeProfiles(raw.performerProfiles, performers, videos, categories),
    sorts,
    keywordPages: normalizeKeywordPages(raw.keywordPages, byId),
    homeListings: homeListings.length ? homeListings : [...videos].sort((a, b) => b.views - a.views).slice(0, 60),
  };
}

export function getStaticCatalog(): StaticCatalog {
  if (cached) return cached;
  const manifestPath = path.join(process.cwd(), ".generated/eporner-seo-manifest.json");
  const raw = existsSync(manifestPath) ? readJson(manifestPath) : null;
  cached = normalizeManifest(raw ?? fallbackManifest());
  return cached;
}

export function getStaticVideo(id: string): EpornerVideo | undefined {
  return getStaticCatalog().videos.find((video) => video.id === id);
}

export function getStaticCategory(slug: string): StaticCategory | undefined {
  return getStaticCatalog().categories.find((category) => category.slug === slug);
}

export function getStaticKeywordPage(slug: string): StaticKeywordPage | undefined {
  return getStaticCatalog().keywordPages.find((page) => page.slug === slug);
}

export function getStaticPerformer(id: number | string): EpornerPornstar | undefined {
  const numericId = Number(id);
  return getStaticCatalog().performers.find((performer) => performer.id === numericId);
}

export function getStaticPerformerProfile(id: number | string): StaticPerformerProfile | undefined {
  const numericId = Number(id);
  return getStaticCatalog().performerProfiles.find((performer) => performer.id === numericId);
}

/** Build-time catalog listings at or below `maxSeconds` (unknown durations
 *  are excluded), most watched first — the source for the reels page. */
export function getShortCatalogVideos(maxSeconds = 300, limit = 30): EpornerVideo[] {
  return getStaticCatalog().videos
    .filter((video) => video.length_sec > 0 && video.length_sec <= maxSeconds)
    .sort((a, b) => b.views - a.views)
    .slice(0, limit);
}

/** Useful for isolated pipeline tests; production has one build-time load. */
export function clearStaticCatalogCache(): void {
  cached = null;
}
