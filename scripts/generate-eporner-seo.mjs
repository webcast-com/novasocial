#!/usr/bin/env node
/**
 * Acquire the bounded external catalog used by the Next.js static export.
 *
 * This is the data half of the AfterDark SEO stage, adapted for App Router:
 * it writes an ignored manifest which server components read during `next
 * build`. It does not inject markup into Next's hydration tree. Category
 * listing requests are sequential, use 60 rows, and share one 220-request
 * default budget. Direct invocation is offline; normal builds opt in with
 * EPORNER_SITEMAP_ONLINE=1 and EPORNER_SITEMAP_OFFLINE=1 always wins.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  cleanCategories,
  cleanPerformers,
  cleanVideos,
  matchesPerformer,
} from "./fetch-eporner-catalog.mjs";
import { ROOT, readJson, writeJson } from "./lib/eporner-static.mjs";
import { loadSiteModule } from "./lib/site-module.mjs";

export const HUB_PAGE_SIZE = 60;
export const HUB_MAX_REQUESTS_DEFAULT = 220;
/** A word gets a page of its own only with plenty of videos: `matches` on Eporner, and
 *  `videos` that are left after the filters. A page shows at most `size` of them. */
export const KEYWORD_PAGES = Object.freeze({ words: 20, matches: 1000, videos: 24, size: 60 });
/** How often a failed search is tried again: for one word, and in one build. */
const KEYWORD_RETRIES = Object.freeze({ word: 2, build: 6 });
/** The most watched of the last month, without low-quality copies. Far more than a page
 *  holds, because the filters drop a good part. */
const KEYWORD_SEARCH = {
  order: "top-monthly",
  lq: "0",
  per_page: "300",
  thumbsize: "big",
  thumbs: "default",
  fields: "pornstars,categories,quality",
};
export const MANIFEST_PATH = path.join(ROOT, ".generated/eporner-seo-manifest.json");
const API_BASE = (process.env.NEXT_PUBLIC_EPORNER_API_BASE || "https://www.eporner.com/api/v2").replace(/\/+$/, "");
const CATEGORY_PATH = path.join(ROOT, "data/eporner-categories.json");
const PERFORMER_PATH = path.join(ROOT, "data/eporner-performers.json");
const CATALOG_PATH = path.join(ROOT, ".generated/eporner-catalog-snapshot.json");
const RELATED_PATH = path.join(ROOT, ".generated/eporner-performer-snapshot.json");
const FEATURED_PATH = path.join(ROOT, "data/featured-keywords.json");
const TIMEOUT_MS = 15_000;
const SORT_LABELS = {
  latest: "Latest",
  longest: "Longest",
  shortest: "Shortest",
  "top-rated": "Top rated",
  "most-popular": "Most popular",
  "top-weekly": "Top this week",
  "top-monthly": "Top this month",
};

export function onlineEnabled() {
  return process.env.EPORNER_SITEMAP_ONLINE === "1" && process.env.EPORNER_SITEMAP_OFFLINE !== "1";
}

export function readRequestBudget(raw = process.env.EPORNER_MAX_REQUESTS ?? process.env.EPORNER_SITEMAP_MAX_REQUESTS) {
  if (raw === undefined || raw === "") return HUB_MAX_REQUESTS_DEFAULT;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 1) {
    console.warn(`SEO: request budget "${raw}" is not positive; using ${HUB_MAX_REQUESTS_DEFAULT}.`);
    return HUB_MAX_REQUESTS_DEFAULT;
  }
  return Math.floor(value);
}

/** Read the actual order enum from the checked-in API description. */
export function readSortOrders() {
  try {
    const spec = JSON.parse(readFileSync(path.join(ROOT, "scripts/eporner-api-v2.openapi.json"), "utf8"));
    const parameters = spec.paths?.["/video/search/"]?.get?.parameters || [];
    const order = parameters.find((parameter) => parameter.name === "order");
    const values = order?.schema?.enum;
    if (!Array.isArray(values) || !values.length) return [];
    return values.filter((value) => typeof value === "string" && /^[a-z]+(?:-[a-z]+)*$/.test(value));
  } catch {
    return [];
  }
}

export const SORT_ORDERS = readSortOrders();

async function fetchJson(endpoint, params = {}) {
  const url = new URL(`${API_BASE}${endpoint}`);
  url.searchParams.set("format", "json");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const response = await fetch(url, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    const error = new Error(`${endpoint} -> HTTP ${response.status}`);
    error.retryAfter = Number(response.headers.get("retry-after")) || 0;
    throw error;
  }
  return response.json();
}

function uniqueBySlug(categories) {
  const seen = new Set();
  const output = [];
  for (const category of categories) {
    if (!category?.slug || seen.has(category.slug)) continue;
    seen.add(category.slug);
    output.push(category);
  }
  return output;
}

function normalizeProfiles(value, directory) {
  const knownIds = new Set(directory.map((performer) => performer.id));
  const output = [];
  const seen = new Set();
  for (const profile of Array.isArray(value) ? value : []) {
    const performer = cleanPerformers([profile], 1)[0];
    if (!performer || !knownIds.has(performer.id) || seen.has(performer.id)) continue;
    const listings = cleanVideos(profile?.listings).filter((video) => matchesPerformer(video, performer)).slice(0, 12);
    if (!listings.length) continue;
    const topics = new Map();
    for (const video of listings) {
      for (const category of video.categories || []) {
        const key = category.name.toLowerCase();
        const current = topics.get(key) || { name: category.name, slug: category.slug, count: 0 };
        current.count += 1;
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

async function loadInputs() {
  const [snapshot, related, checkedCategories, checkedPerformers] = await Promise.all([
    readJson(CATALOG_PATH),
    readJson(RELATED_PATH),
    readJson(CATEGORY_PATH),
    readJson(PERFORMER_PATH),
  ]);
  const fallbackCategories = cleanCategories([
    ...(Array.isArray(snapshot?.categories) ? snapshot.categories : []),
    ...(Array.isArray(checkedCategories?.categories) ? checkedCategories.categories : []),
  ], Number.POSITIVE_INFINITY);
  let directory = cleanPerformers(
    Array.isArray(snapshot?.directory) && snapshot.directory.length
      ? snapshot.directory
      : Array.isArray(checkedPerformers?.performers) ? checkedPerformers.performers : [],
    100,
  );
  let profiles = normalizeProfiles(snapshot?.performerProfiles, directory);
  // A profile-only fixture still gets real permanent routes without exceeding
  // the established directory cap.
  if (!directory.length && profiles.length) {
    directory = cleanPerformers(profiles, 100);
    profiles = normalizeProfiles(snapshot?.performerProfiles, directory);
  }
  const listings = cleanVideos([
    ...(Array.isArray(snapshot?.listings) ? snapshot.listings : []),
    ...(Array.isArray(related?.videos) ? related.videos : []),
  ]);
  return {
    snapshot,
    categories: uniqueBySlug(fallbackCategories),
    directory,
    profiles,
    listings,
  };
}

export function createVideoIndex() {
  return new Map();
}

/** Global ID deduplication; category membership is additive. */
export function addVideoToIndex(videoIndex, video, categorySlug = "") {
  if (!(videoIndex instanceof Map) || typeof video?.id !== "string" || !video.id) return;
  const current = videoIndex.get(video.id) ?? { video: null, cats: new Set() };
  if (!current.video) current.video = video;
  if (!(current.cats instanceof Set)) current.cats = new Set();
  if (categorySlug) current.cats.add(categorySlug);
  videoIndex.set(video.id, current);
}

function exactCategoryMatch(video, category) {
  return (video.categories || []).some((item) => item.slug === category.slug || Number(item.id) === Number(category.id));
}

export function categoryMatchesSnapshot(video, category, { keywordFallback = false } = {}) {
  if (exactCategoryMatch(video, category)) return true;
  if (!keywordFallback) return false;
  const name = String(category.name || "").trim().toLowerCase();
  if (!name) return false;
  return `${video.keywords || ""} ${video.title || ""}`.toLowerCase().includes(name);
}

function seedCategoryPages(categories, videos, videoIndex, { keywordFallback }) {
  const byCategory = new Map();
  for (const category of categories) {
    const matches = videos.filter((video) => categoryMatchesSnapshot(video, category, { keywordFallback })).slice(0, 120);
    byCategory.set(category.slug, matches);
    for (const video of matches) addVideoToIndex(videoIndex, video, category.slug);
  }
  return byCategory;
}

function rankCategories(categories, videos) {
  const mentions = new Map();
  for (const video of videos) {
    for (const category of video.categories || []) {
      mentions.set(category.slug, (mentions.get(category.slug) || 0) + 1);
    }
  }
  return [...categories].sort((a, b) =>
    (Number(b.count) || 0) - (Number(a.count) || 0)
    || (mentions.get(b.slug) || 0) - (mentions.get(a.slug) || 0)
    || a.name.localeCompare(b.name));
}

/**
 * Fetch one page per category first, then deepen full categories in ranked
 * order. Every await is in a loop: no concurrent provider requests.
 */
export async function fetchHubRounds({
  categories,
  byCategory,
  videoIndex,
  totals = new Map(),
  api = fetchJson,
  budget = HUB_MAX_REQUESTS_DEFAULT,
  pageSize = HUB_PAGE_SIZE,
  log = () => {},
}) {
  const requestBudget = Number.isFinite(budget) && budget >= 1 ? Math.floor(budget) : HUB_MAX_REQUESTS_DEFAULT;
  const requestPageSize = Number.isInteger(pageSize) && pageSize > 0
    ? Math.min(pageSize, HUB_PAGE_SIZE)
    : HUB_PAGE_SIZE;
  let spent = 0;
  let stopped = "";
  const full = new Set();

  const fetchPage = async (category, page) => {
    spent += 1;
    try {
      const data = await api("/video/search/", {
        query: category.name,
        page: String(page),
        per_page: String(requestPageSize),
        order: "most-popular",
        thumbsize: "big",
        thumbs: "default",
        fields: "pornstars,categories,quality",
      });
      const rows = cleanVideos(data?.videos, requestPageSize);
      const merged = new Map((byCategory.get(category.slug) || []).map((video) => [video.id, video]));
      for (const video of rows) {
        if (!merged.has(video.id)) merged.set(video.id, video);
        addVideoToIndex(videoIndex, video, category.slug);
      }
      byCategory.set(category.slug, [...merged.values()]);
      const total = Number(data?.total_count);
      if (Number.isFinite(total) && total >= 0) totals.set(category.slug, total);
      if (rows.length === requestPageSize) full.add(category.slug);
      else full.delete(category.slug);
      return rows;
    } catch (error) {
      full.delete(category.slug);
      log(`SEO: ${category.slug} page ${page} unavailable: ${error.message}`);
      return null;
    }
  };

  for (const category of categories) {
    if (spent >= requestBudget) {
      stopped = `request budget of ${requestBudget} reached in the first round`;
      break;
    }
    await fetchPage(category, 1);
  }

  if (!stopped) {
    for (const category of categories) {
      let page = 2;
      while (full.has(category.slug)) {
        if (spent >= requestBudget) {
          stopped = `request budget of ${requestBudget} reached while deepening ${category.slug}`;
          break;
        }
        const rows = await fetchPage(category, page);
        if (!rows) break;
        page += 1;
      }
      if (stopped) break;
    }
  }

  for (const [slug, videos] of byCategory) {
    for (const video of videos) addVideoToIndex(videoIndex, video, slug);
  }
  log(`SEO: ${spent} sequential listing requests${stopped ? `; ${stopped}` : ""}`);
  return { spent, stopped };
}

function byNewest(a, b) {
  return (Number.isFinite(Date.parse(b.added)) ? Date.parse(b.added) : 0) - (Number.isFinite(Date.parse(a.added)) ? Date.parse(a.added) : 0);
}

function offlineSortIds(orders, videoIndex, generalListings) {
  const videos = [...videoIndex.values()].map((entry) => entry.video).filter(Boolean);
  const byId = (rows) => rows.filter(Boolean).map((video) => video.id);
  const output = {};
  for (const order of orders) {
    if (order === "top-monthly") output[order] = byId(generalListings);
    else if (order === "latest") output[order] = byId([...videos].sort(byNewest));
    else if (order === "longest") output[order] = byId([...videos].sort((a, b) => b.length_sec - a.length_sec));
    else if (order === "shortest") output[order] = byId([...videos].filter((video) => video.length_sec > 0).sort((a, b) => a.length_sec - b.length_sec));
    else if (order === "top-rated") output[order] = byId([...videos].sort((a, b) => Number(b.rate) - Number(a.rate)));
    else if (order === "most-popular") output[order] = byId([...videos].sort((a, b) => b.views - a.views));
    else output[order] = []; // No weekly series is present in the snapshot.
  }
  return output;
}

async function acquireSortListings({ orders, videoIndex, generalListings, online }) {
  const output = offlineSortIds(orders, videoIndex, generalListings);
  if (!online) return output;
  for (const order of orders) {
    try {
      const data = await fetchJson("/video/search/", {
        query: "all",
        page: "1",
        per_page: "60",
        order,
        thumbsize: "medium",
        thumbs: "default",
        fields: "pornstars,categories,quality",
      });
      const rows = cleanVideos(data?.videos, 60);
      output[order] = rows.map((video) => video.id);
      for (const video of rows) addVideoToIndex(videoIndex, video);
    } catch (error) {
      console.warn(`SEO: ${order} sort snapshot unavailable: ${error.message}`);
    }
  }
  return output;
}

const waitSeconds = (seconds) => new Promise((resolve) => setTimeout(resolve, seconds * 1000));

/**
 * One page for each word of `pages` in data/featured-keywords.json. Without its videos such
 * a page is worth nothing in a search engine, so a word with too few of them gets none, and
 * a search that fails is tried again: the page would otherwise be gone until the next build.
 */
export async function fetchKeywordPages({ words, categories, videoIndex, api = fetchJson, wait = waitSeconds, log = () => {} }) {
  const { cleanKeyword, keywordKey, keywordSlug, pickForKeyword } = await loadSiteModule("reel-keywords");
  // A second page about the same thing would only compete with the first one.
  const taken = new Map(categories.flatMap(({ name, slug }) => [name, slug].map((text) => [keywordKey(text), `the "${name}" category page`])));
  const pages = [];
  let retried = 0;

  const search = async (query) => {
    for (let attempt = 0; ; attempt += 1) {
      try {
        const data = await api("/video/search/", { query, ...KEYWORD_SEARCH });
        if (!Array.isArray(data?.videos)) throw new Error("reply without a video list");
        return data;
      } catch (error) {
        if (attempt >= KEYWORD_RETRIES.word || retried >= KEYWORD_RETRIES.build) throw error;
        retried += 1;
        // A provider that is busy says how many seconds to wait.
        await wait(Math.min(error.retryAfter || 10, 60));
      }
    }
  };

  for (const [index, word] of words.entries()) {
    const label = cleanKeyword(String(word));
    const name = label.charAt(0).toUpperCase() + label.slice(1);
    const key = keywordKey(label);
    const skip = (reason) => log(`SEO: no keyword page for "${word}": ${reason}`);
    const problem = index >= KEYWORD_PAGES.words ? `only the first ${KEYWORD_PAGES.words} words are used`
      : !key ? "not a usable word"
        : taken.has(key) ? `already covered by ${taken.get(key)}` : "";
    if (problem) {
      skip(problem);
      continue;
    }
    taken.set(key, `the page for "${word}"`);
    try {
      const data = await search(label);
      const totalCount = Number(data.total_count) || 0;
      // The filter reads the full reply: `cleanVideos` shortens tags and drops a category.
      const videos = cleanVideos(pickForKeyword(data.videos.filter(Boolean), label), KEYWORD_PAGES.size);
      if (totalCount < KEYWORD_PAGES.matches || videos.length < KEYWORD_PAGES.videos) {
        skip(`too few videos (${totalCount} on Eporner, ${videos.length} usable; needs ${KEYWORD_PAGES.matches} and ${KEYWORD_PAGES.videos})`);
        continue;
      }
      for (const video of videos) addVideoToIndex(videoIndex, video);
      pages.push({ name, slug: keywordSlug(label), totalCount, videoIds: videos.map((video) => video.id) });
      log(`SEO: keyword page "${name}": ${videos.length} of ${totalCount} videos`);
    } catch (error) {
      skip(`search failed (${error.message})`);
    }
  }
  return pages;
}

function manifestFrom({ snapshot, categories, directory, profiles, listings, videoIndex, byCategory, totals, sorts, keywordPages, spent, budget, online }) {
  const videos = [...videoIndex.values()].map((entry) => entry.video).filter(Boolean);
  const byId = new Map(videos.map((video) => [video.id, video]));
  const ids = (rows) => rows.map((video) => video.id).filter((id) => byId.has(id));
  const categoryRows = categories.map((category) => {
    const all = byCategory.get(category.slug) || [];
    const pages = [];
    for (let page = 1; page <= Math.max(1, Math.ceil(all.length / HUB_PAGE_SIZE)); page += 1) {
      const pageVideos = all.slice((page - 1) * HUB_PAGE_SIZE, page * HUB_PAGE_SIZE);
      if (page > 1 && !pageVideos.length) break;
      pages.push({ page, videoIds: ids(pageVideos) });
    }
    return {
      id: category.id,
      name: category.name,
      slug: category.slug,
      url: category.url,
      count: Number(category.count) || 0,
      totalCount: Number(totals.get(category.slug)) || all.length,
      pages,
    };
  });
  const profileRows = profiles.map((profile) => ({
    ...profile,
    listingIds: ids(profile.listings),
    listings: undefined,
  }));
  const home = [...videos].sort((a, b) => b.views - a.views).slice(0, 60).map((video) => video.id);
  return {
    version: 1,
    generatedAt: typeof snapshot?.generatedAt === "string" && Number.isFinite(Date.parse(snapshot.generatedAt)) ? snapshot.generatedAt : null,
    online,
    requestCount: spent,
    requestBudget: budget,
    pageSize: HUB_PAGE_SIZE,
    videos,
    categories: categoryRows,
    performers: directory,
    performerProfiles: profileRows,
    sorts: Object.fromEntries(Object.entries(sorts).map(([order, idsForOrder]) => [order, idsForOrder.filter((id) => byId.has(id))])),
    keywordPages,
    homeListingIds: home,
  };
}

export async function generateManifest() {
  const online = onlineEnabled();
  const budget = readRequestBudget();
  const input = await loadInputs();
  let categories = input.categories;
  if (online) {
    try {
      const data = await fetchJson("/categories/");
      const live = cleanCategories(data?.categories, Number.POSITIVE_INFINITY);
      if (live.length) {
        categories = uniqueBySlug([...live, ...categories]);
        console.log(`SEO: ${live.length} live categories; merged with checked-in fallback`);
      }
    } catch (error) {
      console.warn(`SEO: category refresh unavailable; using snapshot (${error.message})`);
    }
  }

  const videoIndex = createVideoIndex();
  for (const video of input.listings) {
    addVideoToIndex(videoIndex, video);
    for (const category of video.categories || []) addVideoToIndex(videoIndex, video, category.slug);
  }
  for (const profile of input.profiles) {
    for (const video of profile.listings) addVideoToIndex(videoIndex, video);
  }
  const allVideos = [...videoIndex.values()].map((entry) => entry.video);
  const byCategory = seedCategoryPages(categories, allVideos, videoIndex, { keywordFallback: !online });
  const totals = new Map();
  let spent = 0;
  if (online && categories.length) {
    const result = await fetchHubRounds({
      categories: rankCategories(categories, allVideos),
      byCategory,
      videoIndex,
      totals,
      budget,
      log: console.log,
    });
    spent = result.spent;
  } else {
    console.log(`SEO: offline snapshot; ${videoIndex.size} unique validated listings`);
  }
  // Include any category rows added by a refresh in the global index.
  for (const [slug, videos] of byCategory) {
    for (const video of videos) addVideoToIndex(videoIndex, video, slug);
  }
  const sorts = await acquireSortListings({ orders: SORT_ORDERS, videoIndex, generalListings: input.listings, online });
  const words = (await readJson(FEATURED_PATH))?.pages;
  const keywordPages = online && Array.isArray(words)
    ? await fetchKeywordPages({ words, categories, videoIndex, log: console.log })
    : [];
  const manifest = manifestFrom({
    ...input,
    categories,
    videoIndex,
    byCategory,
    totals,
    sorts,
    keywordPages,
    spent,
    budget,
    online,
  });
  if (process.env.EPORNER_CATALOG_REQUIRE_SNAPSHOT === "1" && !manifest.videos.length) {
    throw new Error("EPORNER_CATALOG_REQUIRE_SNAPSHOT=1 but no validated listings are available.");
  }
  await writeJson(MANIFEST_PATH, manifest);
  console.log(`SEO: wrote ${MANIFEST_PATH} (${manifest.videos.length} videos, ${manifest.categories.length} categories, ${manifest.keywordPages.length} keyword pages, ${manifest.performerProfiles.length} selected profiles)`);
  return manifest;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  generateManifest().catch((error) => {
    console.error(`SEO: ${error.message}`);
    process.exitCode = 1;
  });
}
