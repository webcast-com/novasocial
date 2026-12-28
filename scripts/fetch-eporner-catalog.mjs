#!/usr/bin/env node
/**
 * Build a bounded, best-effort snapshot of the external Eporner catalog.
 *
 * This is the NovaSocial counterpart of AfterDark's fetch-content.mjs. It never
 * reads or writes data/discover-videos.json: curated records and third-party
 * records have separate files and separate generation paths.
 *
 * Normal dev/build runs are offline and use the last snapshot plus the checked-
 * in API captures. Set EPORNER_SITEMAP_ONLINE=1 for a best-effort refresh;
 * EPORNER_SITEMAP_OFFLINE=1 always wins. Requests are sequential because the
 * provider asks for one request at a time.
 */
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadSiteModuleSync } from "./lib/site-module.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API_BASE = (process.env.NEXT_PUBLIC_EPORNER_API_BASE || "https://www.eporner.com/api/v2").replace(/\/+$/, "");
const OUTPUT_PATH = path.join(ROOT, ".generated/eporner-catalog-snapshot.json");
const RELATED_PATH = path.join(ROOT, ".generated/eporner-performer-snapshot.json");
const CATEGORY_PATH = path.join(ROOT, "data/eporner-categories.json");
const PERFORMER_PATH = path.join(ROOT, "data/eporner-performers.json");

// Keep NovaSocial's established 100-performer scope. AfterDark captures three
// pages of 100; two pages of 50 match our checked-in directory capture instead.
export const CATALOG_LIMITS = Object.freeze({
  listings: 36,
  categories: 30,
  directoryPages: 2,
  directoryPageSize: 50,
  directoryMax: 100,
  performerThumbs: 60,
  profiles: 6,
});
const VIDEO_ID = /^[A-Za-z0-9]{11}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const EXCLUDED_CATEGORY_SLUGS = new Set(["teens", "teen"]);
const TIMEOUT_MS = 15_000;

function text(value, maxLength = 500) {
  return typeof value === "string" || typeof value === "number" ? String(value).trim().slice(0, maxLength) : "";
}

function count(value, fallback = 0) {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : fallback;
}

function isEpornerHost(hostname) {
  return hostname === "eporner.com" || hostname.endsWith(".eporner.com");
}

function httpsUrl(value, { eporner = false, pathname = null } = {}) {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return "";
    if (eporner && !isEpornerHost(url.hostname)) return "";
    if (pathname && !pathname.test(url.pathname)) return "";
    return url.toString();
  } catch {
    return "";
  }
}

function normalizeName(value) {
  return text(value, 200).toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function categorySlug(category) {
  return text(category?.slug || text(category?.name, 120).toLowerCase().replace(/[^a-z0-9]+/g, "-"), 120).toLowerCase().replace(/^-|-$/g, "");
}

function validCategoryRef(category) {
  if (!category || !Number.isInteger(Number(category.id))) return null;
  const name = text(category.name, 120);
  const slug = categorySlug(category);
  if (!name || !SLUG.test(slug) || EXCLUDED_CATEGORY_SLUGS.has(slug)) return null;
  const url = category.url === undefined ? "" : httpsUrl(category.url, { eporner: true, pathname: /^\/cat\// });
  if (category.url !== undefined && !url) return null;
  return { id: Number(category.id), name, slug, ...(url ? { url } : {}) };
}

export function cleanCategory(category) {
  const cleaned = validCategoryRef(category);
  if (!cleaned?.url) return null;
  return { ...cleaned, count: count(category.videos ?? category.count ?? category.total_count ?? category.total_videos) };
}

export function cleanCategories(categories, limit = CATALOG_LIMITS.categories) {
  if (!Array.isArray(categories) || limit <= 0) return [];
  const seen = new Set();
  const output = [];
  for (const category of categories) {
    const cleaned = cleanCategory(category);
    if (!cleaned || seen.has(cleaned.slug)) continue;
    seen.add(cleaned.slug);
    output.push(cleaned);
    if (output.length >= limit) break;
  }
  return output;
}

export function cleanPerformer(performer) {
  if (!performer || !Number.isInteger(performer.id) || performer.id <= 0) return null;
  const name = text(performer.name, 160);
  const url = httpsUrl(performer.url, { eporner: true, pathname: /^\/pornstar\// });
  if (!name || !url || (performer.gender !== "female" && performer.gender !== "male")) return null;
  if (!Number.isInteger(performer.videos) || performer.videos < 0 || !Number.isInteger(performer.photos) || performer.photos < 0) return null;
  return { id: performer.id, name, url, gender: performer.gender, videos: performer.videos, photos: performer.photos };
}

export function cleanPerformers(performers, limit = CATALOG_LIMITS.directoryMax) {
  if (!Array.isArray(performers) || limit <= 0) return [];
  const ids = new Set();
  const output = [];
  for (const performer of performers) {
    const cleaned = cleanPerformer(performer);
    // Provider IDs, not names, identify permanent profiles. Two performers can
    // legitimately share a display name and must retain distinct exact-ID routes.
    if (!cleaned || ids.has(cleaned.id)) continue;
    ids.add(cleaned.id);
    output.push(cleaned);
    if (output.length >= limit) break;
  }
  return output;
}

function validPerformerRef(person) {
  if (!person || !Number.isInteger(Number(person.id)) || Number(person.id) <= 0) return null;
  const name = text(person.name, 160);
  if (!name) return null;
  const url = person.url === undefined ? "" : httpsUrl(person.url, { eporner: true, pathname: /^\/pornstar\// });
  if (person.url !== undefined && !url) return null;
  return { id: Number(person.id), name, ...(url ? { url } : {}) };
}

function videoSourceUrl(value, id) {
  const url = httpsUrl(value, { eporner: true });
  if (!url) return "";
  const match = new URL(url).pathname.match(/^\/(?:video-([A-Za-z0-9]{11})|video\/([A-Za-z0-9]{11}))(?:\/|$)/);
  return (match?.[1] ?? match?.[2]) === id ? url : "";
}

function videoEmbedUrl(value, id) {
  const url = httpsUrl(value, { eporner: true, pathname: new RegExp(`^/embed/${id}/?$`) });
  return url;
}

/** Wording that suggests a minor or rape never enters the catalog: no snapshot,
 *  no page and no sitemap entry. The rule is shared with the site. */
function describesAbuse(listing) {
  return loadSiteModuleSync("reel-keywords").describesAbuse(listing);
}

/** Normalize one API listing, rejecting incomplete or mismatched URLs. */
export function cleanVideo(video) {
  if (!video || !VIDEO_ID.test(String(video.id || ""))) return null;
  const id = String(video.id);
  const title = text(video.title, 160);
  const source = videoSourceUrl(video.url, id);
  const embed = videoEmbedUrl(video.embed, id);
  if (!title || !source || !embed) return null;
  const thumbnail = httpsUrl(video.default_thumb?.src, { eporner: true });
  const categories = Array.isArray(video.categories) ? video.categories.map(validCategoryRef).filter(Boolean) : [];
  const performers = Array.isArray(video.pornstars) ? video.pornstars.map(validPerformerRef).filter(Boolean) : [];
  const output = {
    id,
    title,
    keywords: text(video.keywords, 400),
    views: count(video.views),
    rate: text(video.rate, 20),
    url: source,
    added: text(video.added, 19),
    length_sec: count(video.length_sec),
    length_min: text(video.length_min, 30),
    embed,
    categories,
    pornstars: performers,
  };
  if (describesAbuse(output)) return null;
  if (thumbnail) {
    output.default_thumb = {
      size: ["small", "medium", "big"].includes(video.default_thumb?.size) ? video.default_thumb.size : "medium",
      width: count(video.default_thumb?.width),
      height: count(video.default_thumb?.height),
      src: thumbnail,
    };
  }
  return output;
}

export function cleanVideos(videos, limit = Number.POSITIVE_INFINITY) {
  if (!Array.isArray(videos) || limit <= 0) return [];
  const seen = new Set();
  const output = [];
  for (const video of videos) {
    const cleaned = cleanVideo(video);
    if (!cleaned || seen.has(cleaned.id)) continue;
    seen.add(cleaned.id);
    output.push(cleaned);
    if (output.length >= limit) break;
  }
  return output;
}

/** Exact provider IDs are required; a same-name search result is not enough. */
export function matchesPerformer(video, performer) {
  const id = Number(performer?.id);
  if (!Number.isInteger(id) || id <= 0 || !Array.isArray(video?.pornstars)) return false;
  return video.pornstars.some((person) => Number(person?.id) === id);
}

async function getJson(endpoint, params = {}) {
  const url = new URL(`${API_BASE}${endpoint}`);
  url.searchParams.set("format", "json");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) throw new Error(`${endpoint} -> HTTP ${response.status}`);
  return response.json();
}

async function readJson(filePath) {
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch {
    return null;
  }
}

async function fetchListings() {
  const data = await getJson("/video/search/", {
    query: "all",
    page: 1,
    per_page: CATALOG_LIMITS.listings,
    order: "top-monthly",
    thumbsize: "medium",
    thumbs: "default",
    fields: "pornstars,categories,quality",
  });
  return cleanVideos(data?.videos, CATALOG_LIMITS.listings);
}

async function fetchCategories() {
  const data = await getJson("/categories/");
  return cleanCategories(data?.categories, CATALOG_LIMITS.categories);
}

async function fetchDirectoryPage(page) {
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    try {
      return await getJson("/pornstars/", { page, per_page: CATALOG_LIMITS.directoryPageSize });
    } catch (error) {
      if (attempt === 3) throw error;
      await new Promise((resolve) => setTimeout(resolve, attempt * 1500));
    }
  }
  throw new Error("unreachable");
}

async function fetchDirectory() {
  const output = [];
  for (let page = 1; page <= CATALOG_LIMITS.directoryPages; page += 1) {
    let data;
    try {
      data = await fetchDirectoryPage(page);
    } catch (error) {
      if (!output.length) throw error;
      console.warn(`Catalog snapshot: keeping partial directory after page ${page} failed: ${error.message}`);
      break;
    }
    const rows = Array.isArray(data?.pornstars) ? data.pornstars : [];
    const combined = cleanPerformers([...output, ...rows], CATALOG_LIMITS.directoryMax);
    output.length = 0;
    output.push(...combined);
    if (output.length >= CATALOG_LIMITS.directoryMax || rows.length < CATALOG_LIMITS.directoryPageSize) break;
    if (Number(data?.total_pages) && page >= Number(data.total_pages)) break;
  }
  if (!output.length) throw new Error("No valid performers returned");
  return output;
}

async function fetchPerformerThumbs(directory) {
  const output = [];
  let successfulResponses = 0;
  for (const performer of directory.slice(0, CATALOG_LIMITS.performerThumbs)) {
    try {
      const data = await getJson("/video/search/", {
        query: performer.name,
        page: 1,
        per_page: 6,
        order: "top-rated",
        thumbsize: "medium",
        thumbs: "default",
        fields: "pornstars",
      });
      successfulResponses += 1;
      const match = cleanVideos(data?.videos).find((video) => matchesPerformer(video, performer));
      const thumb = match?.default_thumb?.src ?? "";
      output.push({ id: performer.id, name: performer.name, thumb, miss: !thumb, checkedAt: Date.now() });
    } catch {
      // Do not replace a previous good thumbnail with a transient failure.
    }
  }
  if (!successfulResponses) throw new Error("No performer thumbnail lookups succeeded");
  return output;
}

function cleanTopics(topics) {
  if (!Array.isArray(topics)) return [];
  const seen = new Set();
  const output = [];
  for (const topic of topics) {
    const name = text(topic?.name, 120);
    const key = name.toLowerCase();
    if (!name || seen.has(key)) continue;
    seen.add(key);
    output.push({ name, count: count(topic.count) });
  }
  return output.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 8);
}

function cleanProfile(profile) {
  const performer = cleanPerformer(profile);
  if (!performer || !Array.isArray(profile.listings)) return null;
  const listings = cleanVideos(profile.listings).filter((video) => matchesPerformer(video, performer)).slice(0, 12);
  if (!listings.length) return null;
  return {
    ...performer,
    slug: normalizeName(performer.name).replace(/\s+/g, "-").slice(0, 80),
    listings,
    topics: cleanTopics(profile.topics),
    generatedAt: count(profile.generatedAt),
  };
}

function cleanProfiles(profiles) {
  if (!Array.isArray(profiles)) return [];
  const seen = new Set();
  const output = [];
  for (const profile of profiles) {
    const cleaned = cleanProfile(profile);
    if (!cleaned || seen.has(cleaned.id)) continue;
    seen.add(cleaned.id);
    output.push(cleaned);
    if (output.length >= CATALOG_LIMITS.profiles) break;
  }
  return output;
}

async function fetchPerformerProfiles(directory) {
  const output = [];
  for (const performer of directory.slice(0, CATALOG_LIMITS.profiles)) {
    try {
      const data = await getJson("/video/search/", {
        query: performer.name,
        page: 1,
        per_page: 12,
        order: "most-popular",
        thumbsize: "medium",
        thumbs: "default",
        fields: "pornstars,categories,quality",
      });
      const listings = cleanVideos(data?.videos).filter((video) => matchesPerformer(video, performer));
      if (!listings.length) continue;
      const topics = new Map();
      for (const video of listings) {
        for (const category of video.categories ?? []) {
          const key = category.name.toLowerCase();
          const current = topics.get(key) ?? { name: category.name, count: 0 };
          current.count += 1;
          topics.set(key, current);
        }
      }
      const profile = cleanProfile({
        ...performer,
        listings: [...listings].sort((a, b) => b.views - a.views).slice(0, 12),
        topics: [...topics.values()],
        generatedAt: Date.now(),
      });
      if (profile) output.push(profile);
    } catch (error) {
      console.warn(`Catalog snapshot: profile for ${performer.name} skipped: ${error.message}`);
    }
  }
  return output;
}

function cleanThumb(performer) {
  if (!performer || !Number.isInteger(performer.id) || performer.id <= 0 || !text(performer.name)) return null;
  const thumb = httpsUrl(performer.thumb, { eporner: true });
  return {
    id: performer.id,
    name: text(performer.name, 160),
    thumb,
    miss: !thumb,
    checkedAt: count(performer.checkedAt),
  };
}

function cleanThumbs(performers) {
  if (!Array.isArray(performers)) return [];
  const seen = new Set();
  const output = [];
  for (const performer of performers) {
    const cleaned = cleanThumb(performer);
    if (!cleaned || seen.has(cleaned.id)) continue;
    seen.add(cleaned.id);
    output.push(cleaned);
    if (output.length >= CATALOG_LIMITS.performerThumbs) break;
  }
  return output;
}

function normalizeSnapshot(value) {
  const directory = cleanPerformers(value?.directory).slice(0, CATALOG_LIMITS.directoryMax);
  const performers = cleanThumbs(value?.performers);
  const profiles = cleanProfiles(value?.performerProfiles);
  return {
    generatedAt: typeof value?.generatedAt === "string" && Number.isFinite(Date.parse(value.generatedAt)) ? value.generatedAt : null,
    listings: cleanVideos(value?.listings),
    categories: cleanCategories(value?.categories, Number.POSITIVE_INFINITY),
    performers,
    directory,
    performerProfiles: profiles,
  };
}

function mergeById(previous, refreshed, limit) {
  const byId = new Map();
  for (const record of [...refreshed, ...previous]) {
    if (record?.id !== undefined && !byId.has(record.id)) byId.set(record.id, record);
  }
  return [...byId.values()].slice(0, limit);
}

async function fallbackSnapshot() {
  const [previousValue, related, categoryFile, performerFile] = await Promise.all([
    readJson(OUTPUT_PATH),
    readJson(RELATED_PATH),
    readJson(CATEGORY_PATH),
    readJson(PERFORMER_PATH),
  ]);
  const previous = normalizeSnapshot(previousValue);
  const relatedListings = cleanVideos(related?.videos);
  const checkedInCategories = cleanCategories(categoryFile?.categories, Number.POSITIVE_INFINITY);
  const checkedInDirectory = cleanPerformers(performerFile?.performers).slice(0, CATALOG_LIMITS.directoryMax);
  return {
    ...previous,
    listings: previous.listings.length ? previous.listings : relatedListings,
    categories: previous.categories.length ? previous.categories : checkedInCategories,
    directory: previous.directory.length ? previous.directory : checkedInDirectory,
  };
}

async function main() {
  const previousValue = await readJson(OUTPUT_PATH);
  const fallback = await fallbackSnapshot();
  const snapshot = { ...fallback };
  const online = process.env.EPORNER_SITEMAP_ONLINE === "1" && process.env.EPORNER_SITEMAP_OFFLINE !== "1";
  let refreshed = false;

  if (online) {
    try {
      const listings = await fetchListings();
      if (listings.length) {
        snapshot.listings = listings;
        refreshed = true;
      }
      console.log(`Catalog snapshot: ${listings.length} valid general listings`);
    } catch (error) {
      console.warn(`Catalog snapshot: listings unavailable; keeping fallback (${error.message})`);
    }
    try {
      const categories = await fetchCategories();
      if (categories.length) {
        snapshot.categories = categories;
        refreshed = true;
      }
      console.log(`Catalog snapshot: ${categories.length} valid categories`);
    } catch (error) {
      console.warn(`Catalog snapshot: categories unavailable; keeping fallback (${error.message})`);
    }
    try {
      const directory = await fetchDirectory();
      snapshot.directory = mergeById(directory, fallback.directory, CATALOG_LIMITS.directoryMax);
      refreshed = true;
      const thumbs = await fetchPerformerThumbs(directory);
      snapshot.performers = mergeById(fallback.performers, thumbs, CATALOG_LIMITS.performerThumbs);
      const profiles = await fetchPerformerProfiles(directory);
      if (profiles.length) snapshot.performerProfiles = mergeById(fallback.performerProfiles, profiles, CATALOG_LIMITS.profiles);
      console.log(`Catalog snapshot: ${snapshot.directory.length} directory performers (100 maximum), ${profiles.length} refreshed profiles`);
    } catch (error) {
      console.warn(`Catalog snapshot: performer enrichment unavailable; keeping fallback (${error.message})`);
    }
  }

  snapshot.generatedAt = refreshed ? new Date().toISOString() : fallback.generatedAt;
  const hasRealData = snapshot.listings.length || snapshot.categories.length || snapshot.directory.length || snapshot.performers.length || snapshot.performerProfiles.length;
  if (process.env.EPORNER_CATALOG_REQUIRE_SNAPSHOT === "1" && !hasRealData) {
    throw new Error("EPORNER_CATALOG_REQUIRE_SNAPSHOT=1 but no real catalog records are available.");
  }
  // Avoid rewriting an unchanged previous snapshot during an unsuccessful
  // online refresh. Offline runs still materialize the checked-in fallback.
  const hasPreviousSnapshot = previousValue && ["listings", "categories", "performers", "directory", "performerProfiles"].every((key) => Array.isArray(previousValue[key]));
  if (hasPreviousSnapshot && online && !refreshed) {
    console.log("Catalog snapshot: no refresh succeeded; previous snapshot left untouched.");
    return;
  }
  const output = {
    source: API_BASE,
    generatedAt: snapshot.generatedAt,
    limits: CATALOG_LIMITS,
    listings: snapshot.listings,
    categories: snapshot.categories,
    performers: snapshot.performers,
    directory: snapshot.directory,
    performerProfiles: snapshot.performerProfiles,
  };
  await mkdir(path.dirname(OUTPUT_PATH), { recursive: true });
  const temporary = `${OUTPUT_PATH}.tmp`;
  await writeFile(temporary, `${JSON.stringify(output, null, 2)}\n`);
  await rename(temporary, OUTPUT_PATH);
  console.log(`Catalog snapshot: wrote ${snapshot.listings.length} listings, ${snapshot.categories.length} categories, ${snapshot.directory.length} directory performers (${online ? "online" : "offline/fallback"}).`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((error) => {
    console.error(`Catalog snapshot failed: ${error.message}`);
    process.exitCode = 1;
  });
}
