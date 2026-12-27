#!/usr/bin/env node
/**
 * Finalize the Next.js static export after the server components have rendered
 * the catalog. No HTML is injected into Next's hydration tree. This stage
 * audits the exported shells/routes and owns the final sitemap/robots/llms
 * artifacts derived from the same manifest.
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanCategories, cleanPerformers, cleanVideos } from "./fetch-eporner-catalog.mjs";
import { inlineCriticalCss } from "./inline-critical-css.mjs";
import { auditClientBundle } from "./lib/client-bundle.mjs";
import {
  ROOT,
  absoluteUrl,
  browsePath,
  externalCategoryPath,
  externalVideoPath,
  keywordPath,
  mergeSitemap,
  performerPath,
  readJson,
  routeFileExists,
  sortPath,
  updateRobots,
  writeVideoSitemap,
} from "./lib/eporner-static.mjs";

const OUT_DIR = process.env.EPORNER_DIST ? path.resolve(process.env.EPORNER_DIST) : path.join(ROOT, "out");
const MANIFEST_PATH = path.join(ROOT, ".generated/eporner-seo-manifest.json");
const CATALOG_PATH = path.join(ROOT, ".generated/eporner-catalog-snapshot.json");
const RELATED_PATH = path.join(ROOT, ".generated/eporner-performer-snapshot.json");
const CURATED_PATH = path.join(ROOT, "data/discover-videos.json");

function validDate(value) {
  return typeof value === "string" && Number.isFinite(Date.parse(value)) ? value.slice(0, 10) : undefined;
}

function externalSitemapRecord(video) {
  if (!video || typeof video.id !== "string" || !video.title) return null;
  const pagePath = externalVideoPath(video.id);
  if (!pagePath) return null;
  const performerNames = (Array.isArray(video.pornstars) ? video.pornstars : []).map((person) => person.name).filter(Boolean);
  const keywordTags = String(video.keywords || "").split(/[,;|]/).map((tag) => tag.trim()).filter(Boolean);
  return {
    pagePath,
    title: video.title,
    description: `${video.title}${performerNames.length ? ` — featuring ${performerNames.join(", ")}` : ""}. External adult video; playback is age-gated.`.slice(0, 500),
    playerUrl: video.embed,
    contentUrl: video.url,
    thumbnailUrl: video.default_thumb?.src,
    durationSeconds: video.length_sec,
    lastModified: video.added,
    categories: (Array.isArray(video.categories) ? video.categories : []).map((category) => category.name).filter(Boolean),
    tags: [...new Set([...performerNames, ...keywordTags])].slice(0, 32),
  };
}

function curatedSitemapRecord(video) {
  if (!video || typeof video.slug !== "string" || !video.slug) return null;
  return {
    pagePath: `/discover/video/${encodeURIComponent(video.slug)}/`,
    title: video.title,
    description: video.description,
    playerUrl: video.playerUrl || "",
    contentUrl: video.sourceUrl || "",
    thumbnailUrl: video.thumbnailUrl || "",
    durationSeconds: video.durationSeconds,
    lastModified: video.publishedAt,
    categories: Array.isArray(video.categories) ? video.categories : [],
    tags: Array.isArray(video.tags) ? video.tags : [],
  };
}

async function loadInputs() {
  const [manifest, snapshot, related, curated, checkedCategories, checkedPerformers] = await Promise.all([
    readJson(MANIFEST_PATH),
    readJson(CATALOG_PATH),
    readJson(RELATED_PATH),
    readJson(CURATED_PATH),
    readJson(path.join(ROOT, "data/eporner-categories.json")),
    readJson(path.join(ROOT, "data/eporner-performers.json")),
  ]);
  const fallbackVideos = [
    ...(Array.isArray(snapshot?.listings) ? snapshot.listings : []),
    ...(Array.isArray(related?.videos) ? related.videos : []),
  ];
  const fallbackCategories = Array.isArray(snapshot?.categories) && snapshot.categories.length
    ? snapshot.categories
    : Array.isArray(checkedCategories?.categories) ? checkedCategories.categories : [];
  const fallbackPerformers = Array.isArray(snapshot?.directory) && snapshot.directory.length
    ? snapshot.directory
    : Array.isArray(checkedPerformers?.performers) ? checkedPerformers.performers : [];
  const videos = cleanVideos(Array.isArray(manifest?.videos) ? manifest.videos : fallbackVideos);
  const categorySource = Array.isArray(manifest?.categories) && manifest.categories.length ? manifest.categories : fallbackCategories;
  const categories = cleanCategories(categorySource, Number.POSITIVE_INFINITY).map((category) => {
    const source = categorySource.find((item) => item?.slug === category.slug);
    return { ...category, pages: Array.isArray(source?.pages) ? source.pages : [] };
  });
  const performers = cleanPerformers(
    Array.isArray(manifest?.performers) && manifest.performers.length ? manifest.performers : fallbackPerformers,
    100,
  );
  return { manifest, snapshot, videos, categories, performers, curated: Array.isArray(curated?.videos) ? curated.videos : [] };
}

function sitemapEntries({ manifest, videos, categories, performers }) {
  const entries = [
    { path: "/discover/external/category/", changeFrequency: "weekly", priority: "0.5" },
    { path: browsePath(), changeFrequency: "weekly", priority: "0.5" },
  ];
  const lastmod = validDate(manifest?.generatedAt || manifest?.snapshot?.generatedAt);
  for (const category of categories) {
    if (!category?.slug || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(category.slug) || ["teens", "teen"].includes(category.slug)) continue;
    entries.push({ path: externalCategoryPath(category.slug), changeFrequency: "weekly", priority: "0.45", lastModified: lastmod });
    entries.push({ path: browsePath(category.slug), changeFrequency: "weekly", priority: "0.45", lastModified: lastmod });
    for (const page of Array.isArray(category.pages) ? category.pages : []) {
      const pageNumber = Number(page?.page);
      const ids = Array.isArray(page?.videoIds) ? page.videoIds : [];
      if (pageNumber > 1 && ids.length) entries.push({ path: externalCategoryPath(category.slug, pageNumber), changeFrequency: "weekly", priority: "0.4", lastModified: lastmod });
    }
  }
  for (const performer of performers) {
    const route = performerPath(performer?.id);
    if (route) entries.push({ path: route, changeFrequency: "monthly", priority: "0.5", lastModified: lastmod });
  }
  for (const video of videos) {
    if (!video?.id) continue;
    entries.push({ path: externalVideoPath(video.id), changeFrequency: "monthly", priority: "0.65", lastModified: lastmod });
  }
  for (const [order, ids] of Object.entries(manifest?.sorts || {})) {
    if (Array.isArray(ids) && ids.length) entries.push({ path: sortPath(order), changeFrequency: "daily", priority: "0.55", lastModified: lastmod });
  }
  for (const page of manifest?.keywordPages || []) {
    entries.push({ path: keywordPath(page?.slug), changeFrequency: "daily", priority: "0.6", lastModified: lastmod });
  }
  // The existing live route is real; no reference room URL is invented for
  // NovaSocial's client-selected Supabase rooms.
  entries.push({ path: "/live/", changeFrequency: "weekly", priority: "0.6" });
  return entries;
}

async function auditRoutes({ manifest, videos, categories, performers }) {
  const required = new Set(["/", "/discover/", "/discover/external/category/", "/discover/external/browse/", "/discover/pornstars/", "/live/"]);
  const validIds = new Set(videos.map((video) => video.id));
  for (const category of categories) {
    if (!category?.slug || ["teens", "teen"].includes(category.slug)) continue;
    required.add(externalCategoryPath(category.slug));
    required.add(browsePath(category.slug));
    for (const page of Array.isArray(category.pages) ? category.pages : []) {
      const pageNumber = Number(page?.page);
      const ids = Array.isArray(page?.videoIds) ? page.videoIds : [];
      if (pageNumber > 1 && ids.some((id) => validIds.has(id))) {
        required.add(externalCategoryPath(category.slug, pageNumber));
      }
    }
  }
  for (const performer of performers) {
    const route = performerPath(performer?.id);
    if (route) required.add(route);
  }
  for (const video of videos) {
    const route = externalVideoPath(video.id);
    if (route) required.add(route);
  }
  for (const [order, ids] of Object.entries(manifest?.sorts || {})) {
    const route = sortPath(order);
    if (route && Array.isArray(ids) && ids.some((id) => validIds.has(id))) required.add(route);
  }
  for (const page of manifest?.keywordPages || []) {
    if (Array.isArray(page?.videoIds) && page.videoIds.some((id) => validIds.has(id))) required.add(keywordPath(page.slug));
  }
  const missing = (await Promise.all([...required].map(async (route) => route && (await routeFileExists(OUT_DIR, route)) ? null : route))).filter(Boolean);
  if (missing.length) throw new Error(`Static export is missing ${missing.length} generated route(s): ${missing.slice(0, 5).join(", ")}`);
  return required.size;
}

async function writeDiscoveryText(entries) {
  const filePath = path.join(OUT_DIR, "llms.txt");
  let base = "";
  try {
    base = await readFile(path.join(ROOT, "public/llms.txt"), "utf8");
  } catch {
    try {
      base = await readFile(filePath, "utf8");
    } catch {
      base = "# VibePulse\n\n> Community and external catalog discovery. Adults only, 18+.\n";
    }
  }
  base = base.split("\n<!-- eporner-generated -->")[0].trimEnd();
  const categoryLinks = entries.filter((entry) => /^\/discover\/external\/(?:category|keyword)\/[a-z0-9-]+\/$/.test(entry.path)).slice(0, 120);
  const lines = [
    "<!-- eporner-generated -->",
    "## Generated external catalog",
    `- [Category index](${absoluteUrl("/discover/external/category/")})`,
    `- [Browse snapshot](${absoluteUrl(browsePath())})`,
    `- [Live community broadcasts](${absoluteUrl("/live/")})`,
    ...categoryLinks.map((entry) => `- [${entry.path.split("/").filter(Boolean).at(-1)}](${absoluteUrl(entry.path)})`),
    "",
    "Permanent external video pages use validated provider IDs at `/discover/external/video/{id}/`. The existing `/discover/video/?id=…` URL remains the interactive compatibility route. Query performer URLs are compatibility fallbacks and are not advertised in the sitemap.",
    "",
  ];
  await writeFile(filePath, `${base}\n\n${lines.join("\n")}`);
}

export async function finalizeExport() {
  const input = await loadInputs();
  const routeCount = await auditRoutes(input);
  const criticalCss = await inlineCriticalCss({ outDir: OUT_DIR });
  const entries = sitemapEntries(input);
  const sitemapPath = path.join(OUT_DIR, "sitemap.xml");
  const urls = await mergeSitemap(sitemapPath, entries, { outDir: OUT_DIR });
  const videoRecords = new Map();
  for (const video of input.curated) {
    const record = curatedSitemapRecord(video);
    if (record) videoRecords.set(record.pagePath, record);
  }
  for (const video of input.videos) {
    const record = externalSitemapRecord(video);
    if (record) videoRecords.set(record.pagePath, record);
  }
  const hasVideoSitemap = await writeVideoSitemap({ outDir: OUT_DIR, videos: [...videoRecords.values()] });
  await updateRobots(OUT_DIR);
  await writeDiscoveryText(entries);
  const clientBundle = await auditClientBundle({ outDir: OUT_DIR });
  console.log(`Prerender finalization: audited ${routeCount} routes; ${urls.length} main sitemap URLs; video sitemap ${hasVideoSitemap ? `${videoRecords.size} entries` : "omitted (no complete records)"}; critical CSS externalized ${criticalCss.pages} page(s); homepage initial JS ${clientBundle.initial.rawBytes} raw / ${clientBundle.initial.gzipBytes} gzip bytes.`);
  return { routeCount, sitemapUrls: urls.length, videoEntries: hasVideoSitemap ? videoRecords.size : 0, criticalCssPages: criticalCss.pages, clientBundle };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  finalizeExport().catch((error) => {
    console.error(`Prerender finalization failed: ${error.message}`);
    process.exitCode = 1;
  });
}
