#!/usr/bin/env node
/**
 * Build a Google Video Sitemap from a bounded Eporner catalog snapshot.
 * No API key is required. If Eporner is unreachable, emit valid empty sitemap
 * data so static builds still succeed; the client-side catalog remains live.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API_BASE = process.env.NEXT_PUBLIC_EPORNER_API_BASE ?? "https://www.eporner.com/api/v2";
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://nova.hyper.co.ke").replace(/\/$/, "");
const CATEGORY_LIMIT = 15;
const CATEGORY_VIDEOS = 8;
const LATEST_VIDEOS = 24;
const CONCURRENCY = 4;
const REQUEST_TIMEOUT_MS = 8_000;

function xmlEscape(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function videoPageUrl(siteUrl, videoId) {
  return `${siteUrl}/discover/video/?id=${encodeURIComponent(videoId)}`;
}

function categoryPageUrl(siteUrl, name) {
  return `${siteUrl}/discover/?q=${encodeURIComponent(name)}`;
}

export function buildVideoSitemap({ siteUrl = SITE_URL, videos = [] }) {
  const entries = videos
    .filter((video) => video?.id && video?.title && video?.embed && (video.default_thumb?.src || video.thumbs?.[0]?.src))
    .map((video) => {
      const thumbnail = video.default_thumb?.src ?? video.thumbs[0].src;
      const categories = video.categories?.map((category) => category.name).filter(Boolean) ?? [];
      const description = `${video.title}${categories.length ? ` — ${categories.join(", ")}` : ""}. External adult video hosted by Eporner.`;
      const duration = Number(video.length_sec);
      const keywords = String(video.keywords ?? "")
        .split(/[,;|]/)
        .map((tag) => tag.trim())
        .filter(Boolean)
        .slice(0, 12);
      const tags = [...new Set([...categories, ...keywords])].slice(0, 32);

      return [
        "  <url>",
        `    <loc>${xmlEscape(videoPageUrl(siteUrl, video.id))}</loc>`,
        "    <video:video>",
        `      <video:thumbnail_loc>${xmlEscape(thumbnail)}</video:thumbnail_loc>`,
        `      <video:title>${xmlEscape(video.title.slice(0, 100))}</video:title>`,
        `      <video:description>${xmlEscape(description.slice(0, 500))}</video:description>`,
        `      <video:player_loc allow_embed="yes">${xmlEscape(video.embed)}</video:player_loc>`,
        ...(Number.isFinite(duration) && duration > 0 ? [`      <video:duration>${Math.floor(duration)}</video:duration>`] : []),
        "      <video:family_friendly>no</video:family_friendly>",
        ...(categories[0] ? [`      <video:category>${xmlEscape(categories[0])}</video:category>`] : []),
        ...tags.map((tag) => `      <video:tag>${xmlEscape(tag.slice(0, 256))}</video:tag>`),
        "      <video:live>no</video:live>",
        "    </video:video>",
        "  </url>",
      ].join("\n");
    });

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">',
    ...entries,
    "</urlset>",
    "",
  ].join("\n");
}

export function buildSitemapData({ siteUrl = SITE_URL, categories = [], videos = [], generatedAt = null }) {
  return {
    generatedAt,
    categoryUrls: categories
      .filter((category) => category?.name)
      .map((category) => ({ name: category.name, url: categoryPageUrl(siteUrl, category.name) })),
    videoCount: videos.filter((video) => video?.id && video?.title).length,
  };
}

function apiUrl(endpoint, params) {
  const url = new URL(`${API_BASE.replace(/\/$/, "")}${endpoint}`);
  url.searchParams.set("format", "json");
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== "") url.searchParams.set(key, String(value));
  }
  return url;
}

async function apiGet(endpoint, params = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const response = await fetch(apiUrl(endpoint, params), {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) throw new Error(`Eporner API returned HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function fetchSearch(query, perPage, order = "most-popular") {
  const result = await apiGet("/video/search/", {
    query,
    per_page: perPage,
    page: 1,
    order,
    thumbsize: "medium",
    thumbs: "default",
    fields: "categories",
  });
  return Array.isArray(result.videos) ? result.videos : [];
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor++;
      try {
        results[index] = await mapper(items[index]);
      } catch (error) {
        console.warn(`Skipping Eporner category sitemap fetch: ${error.message}`);
        results[index] = [];
      }
    }
  }));
  return results;
}

async function fetchCatalog() {
  const [categoriesResult, latestResult] = await Promise.allSettled([
    apiGet("/categories/"),
    fetchSearch("all", LATEST_VIDEOS, "latest"),
  ]);
  const categories = categoriesResult.status === "fulfilled" && Array.isArray(categoriesResult.value.categories)
    ? categoriesResult.value.categories.filter((category) => category?.name)
    : [];
  if (categoriesResult.status === "rejected") console.warn(`Could not fetch Eporner categories: ${categoriesResult.reason.message}`);
  const latestVideos = latestResult.status === "fulfilled" ? latestResult.value : [];
  if (latestResult.status === "rejected") console.warn(`Could not fetch latest Eporner videos: ${latestResult.reason.message}`);

  const categoryResults = await mapLimit(categories.slice(0, CATEGORY_LIMIT), CONCURRENCY, (category) => fetchSearch(category.name, CATEGORY_VIDEOS));
  const videoMap = new Map();
  for (const video of [...latestVideos, ...categoryResults.flat()]) {
    if (!video?.id || !video?.title) continue;
    const current = videoMap.get(video.id);
    if (!current) {
      videoMap.set(video.id, video);
      continue;
    }
    const mergedCategories = new Map(
      [...(current.categories ?? []), ...(video.categories ?? [])].map((category) => [category.id ?? category.name, category])
    );
    videoMap.set(video.id, { ...current, ...video, categories: [...mergedCategories.values()] });
  }
  return { categories, videos: [...videoMap.values()] };
}

async function writeArtifacts(data) {
  const generatedDir = path.join(ROOT, ".generated");
  await mkdir(generatedDir, { recursive: true });
  const sitemapData = {
    ...data,
    ...buildSitemapData({ siteUrl: SITE_URL, categories: data.categories, videos: data.videos, generatedAt: data.generatedAt }),
  };
  await writeFile(path.join(generatedDir, "eporner-sitemap-data.json"), `${JSON.stringify(sitemapData, null, 2)}\n`);
  await writeFile(path.join(ROOT, "public/video-sitemap.xml"), buildVideoSitemap({ videos: data.videos }));
}

async function main() {
  let catalog = { categories: [], videos: [] };
  if (!process.argv.includes("--offline") && process.env.EPORNER_SITEMAP_OFFLINE !== "1") {
    try {
      catalog = await fetchCatalog();
    } catch (error) {
      console.warn(`Eporner sitemap snapshot unavailable; emitting an empty video sitemap: ${error.message}`);
    }
  }

  const data = {
    ...catalog,
    generatedAt: new Date().toISOString(),
  };
  await writeArtifacts(data);
  const withThumbnails = data.videos.filter((video) => video.default_thumb?.src || video.thumbs?.[0]?.src).length;
  console.log(`Wrote video sitemap for ${withThumbnails} videos across ${data.categories.length} category links.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await main();
}
