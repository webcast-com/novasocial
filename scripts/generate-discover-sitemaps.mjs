#!/usr/bin/env node
/** Generate static video sitemap XML exclusively from the site-owned curated catalog. */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://nova.hyper.co.ke").replace(/\/$/, "");

export function seoTitle(topic, fallback) {
  const suffix = " | VibePulse";
  let cleanTopic = String(topic ?? "").replace(/\s+/g, " ").trim();
  if (cleanTopic.length + suffix.length < 50) return fallback;
  cleanTopic = cleanTopic.slice(0, 60 - suffix.length).trimEnd();
  return `${cleanTopic}${suffix}`;
}

function xmlEscape(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

export function slugifyCategory(category) {
  return String(category ?? "")
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function buildSitemapData({ siteUrl = SITE_URL, categories = [], videos = [], performers = [] }) {
  return {
    categoryUrls: categories.map((name) => ({
      name,
      url: `${siteUrl}/discover/category/${slugifyCategory(name)}/`,
    })),
    videoUrls: videos.map((video) => `${siteUrl}/discover/video/${video.slug}/`),
    performerUrls: performers.map((performer) => `${siteUrl}/discover/pornstars/profile/${encodeURIComponent(performer.id)}/`),
    videoCount: videos.length,
    performerCount: performers.length,
  };
}

function isHttpUrl(value) {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" || url.protocol === "http:";
  } catch {
    return false;
  }
}

function videoPageUrl(video, siteUrl) {
  if (video.pagePath) {
    return typeof video.pagePath === "string" && video.pagePath.startsWith("/") ? `${siteUrl}${video.pagePath}` : "";
  }
  if (typeof video.slug !== "string" || !video.slug) return "";
  return `${siteUrl}/discover/video/${encodeURIComponent(video.slug)}/`;
}

function videoSitemapEntry(video, siteUrl) {
  if (!video || typeof video.title !== "string" || !video.title.trim() || typeof video.description !== "string" || !video.description.trim()) return null;
  const pageUrl = videoPageUrl(video, siteUrl);
  const playerUrl = typeof video.playerUrl === "string" ? video.playerUrl : "";
  const contentUrl = typeof video.contentUrl === "string" ? video.contentUrl : "";
  const hasPlayer = isHttpUrl(playerUrl) && playerUrl !== pageUrl;
  const hasContent = isHttpUrl(contentUrl) && contentUrl !== pageUrl;
  // Google requires either a player or a content URL. Never emit an incomplete entry.
  if (!isHttpUrl(pageUrl) || (!hasPlayer && !hasContent)) return null;

  const categories = Array.isArray(video.categories) ? video.categories : [];
  const tags = Array.isArray(video.tags) ? video.tags : [];
  const uniqueTags = [...new Set([...categories, ...tags])]
    .filter((tag) => typeof tag === "string" && tag.trim())
    .slice(0, 32);
  const lines = [
    "  <url>",
    `    <loc>${xmlEscape(pageUrl)}</loc>`,
    "    <video:video>",
    `      <video:thumbnail_loc>${xmlEscape(`${siteUrl}/discover-preview-gated.svg`)}</video:thumbnail_loc>`,
    `      <video:title>${xmlEscape(video.title.slice(0, 100))}</video:title>`,
    `      <video:description>${xmlEscape(video.description.slice(0, 500))}</video:description>`,
  ];
  if (hasContent) lines.push(`      <video:content_loc>${xmlEscape(contentUrl)}</video:content_loc>`);
  if (hasPlayer) lines.push(`      <video:player_loc>${xmlEscape(playerUrl)}</video:player_loc>`);
  if (Number.isInteger(video.durationSeconds) && video.durationSeconds >= 1 && video.durationSeconds <= 28800) lines.push(`      <video:duration>${video.durationSeconds}</video:duration>`);
  lines.push("      <video:family_friendly>no</video:family_friendly>");
  for (const tag of uniqueTags) lines.push(`      <video:tag>${xmlEscape(tag.slice(0, 256))}</video:tag>`);
  lines.push("      <video:live>no</video:live>", "    </video:video>", "  </url>");
  return lines.join("\n");
}

export function buildVideoSitemap({ siteUrl = SITE_URL, videos = [] }) {
  const baseUrl = siteUrl.replace(/\/$/, "");
  const entries = (Array.isArray(videos) ? videos : [])
    .map((video) => videoSitemapEntry(video, baseUrl))
    .filter(Boolean);
  // An empty urlset is not a useful submission and can produce Search Console errors.
  if (entries.length === 0) return "";
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:video="http://www.google.com/schemas/sitemap-video/1.1">',
    ...entries,
    "</urlset>",
    "",
  ].join("\n");
}

function validateCatalog(videos) {
  const seen = new Set();
  for (const video of videos) {
    if (!video || typeof video.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(video.slug) || seen.has(video.slug)) {
      throw new Error(`Invalid or duplicate video slug: ${video?.slug ?? "(missing)"}`);
    }
    seen.add(video.slug);
    if (typeof video.title !== "string" || !video.title.trim() || video.title.length > 100) throw new Error(`Invalid title for ${video.slug}.`);
    if (typeof video.description !== "string" || !video.description.trim() || video.description.length > 500) throw new Error(`Invalid description for ${video.slug}.`);
    if (!Array.isArray(video.categories) || !video.categories.length) throw new Error(`Missing categories for ${video.slug}.`);
    if (!Array.isArray(video.tags)) throw new Error(`Tags must be an array for ${video.slug}.`);
    for (const field of ["thumbnailUrl", "sourceUrl", ...(video.playerUrl ? ["playerUrl"] : [])]) {
      try {
        if (new URL(video[field]).protocol !== "https:") throw new Error();
      } catch {
        throw new Error(`${field} must be an HTTPS URL for ${video.slug}.`);
      }
    }
    if (!video.sourceName || !Number.isFinite(Date.parse(video.publishedAt))) throw new Error(`Missing attribution or publishedAt for ${video.slug}.`);
  }
}

function jsonLiteral(value) {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

async function writeStaticPages(videos) {
  const generatedRoot = path.join(ROOT, "src/app/(app)/discover/(catalog)");
  await rm(generatedRoot, { recursive: true, force: true });
  const categories = new Map();
  for (const video of videos) {
    const videoDir = path.join(generatedRoot, "video", video.slug);
    await mkdir(videoDir, { recursive: true });
    const videoMetadata = {
      title: { absolute: seoTitle(`${video.title} adult video listing (18+)`, `${video.title} adult video details and playback (18+) | VibePulse`) },
      description: video.description,
      openGraph: { url: `${SITE_URL}/discover/video/${video.slug}/` },
      alternates: {
        canonical: `/discover/video/${video.slug}/`,
        languages: {
          en: `/discover/video/${video.slug}/`,
          "x-default": `/discover/video/${video.slug}/`,
        },
      },
      robots: { index: true, follow: true },
      other: { rating: "RTA-5042-1996-1400-1577-RTA" },
    };
    const videoPage = `import type { Metadata } from "next";\nimport { notFound } from "next/navigation";\nimport CuratedVideoPage from "@/components/discover/CuratedVideoPage";\nimport { getDiscoverVideo } from "@/lib/discover/catalog";\n\nexport const metadata: Metadata = ${JSON.stringify(videoMetadata, null, 2)};\nconst slug = ${jsonLiteral(video.slug)};\n\nexport default function Page() {\n  const video = getDiscoverVideo(slug);\n  if (!video) notFound();\n  return <CuratedVideoPage video={video} />;\n}\n`;
    await writeFile(path.join(videoDir, "page.tsx"), videoPage);

    for (const name of video.categories) {
      const slug = slugifyCategory(name);
      if (!slug) continue;
      const category = categories.get(slug) ?? { slug, name, videos: [] };
      if (!category.videos.some((item) => item.slug === video.slug)) category.videos.push(video);
      categories.set(slug, category);
    }
  }

  for (const category of categories.values()) {
    const categoryDir = path.join(generatedRoot, "category", category.slug);
    await mkdir(categoryDir, { recursive: true });
    const description = `Browse ${category.videos.length} curated ${category.name} video ${category.videos.length === 1 ? "page" : "pages"}. Video previews and playback are age-gated.`;
    const categoryMetadata = {
      title: { absolute: seoTitle(`${category.name} video category and results (18+)`, `${category.name} adult videos and related pages (18+) | VibePulse`) },
      description,
      openGraph: { url: `${SITE_URL}/discover/category/${category.slug}/` },
      alternates: {
        canonical: `/discover/category/${category.slug}/`,
        languages: {
          en: `/discover/category/${category.slug}/`,
          "x-default": `/discover/category/${category.slug}/`,
        },
      },
      robots: { index: true, follow: true },
      other: { rating: "RTA-5042-1996-1400-1577-RTA" },
    };
    const categoryPage = `import type { Metadata } from "next";\nimport { notFound } from "next/navigation";\nimport CuratedCategoryPage from "@/components/discover/CuratedCategoryPage";\nimport { getDiscoverCategory } from "@/lib/discover/catalog";\n\nexport const metadata: Metadata = ${JSON.stringify(categoryMetadata, null, 2)};\nconst slug = ${jsonLiteral(category.slug)};\n\nexport default function Page() {\n  const category = getDiscoverCategory(slug);\n  if (!category) notFound();\n  return <CuratedCategoryPage category={category} />;\n}\n`;
    await writeFile(path.join(categoryDir, "page.tsx"), categoryPage);
  }
  return [...categories.values()];
}

export async function generate() {
  const catalogPath = path.join(ROOT, "data/discover-videos.json");
  const parsed = JSON.parse(await readFile(catalogPath, "utf8"));
  if (!parsed || !Array.isArray(parsed.videos)) throw new Error("data/discover-videos.json must contain a videos array.");
  const videos = parsed.videos;
  validateCatalog(videos);
  const categories = await writeStaticPages(videos);
  let performerSnapshot = { performers: [], videos: [] };
  try {
    performerSnapshot = JSON.parse(await readFile(path.join(ROOT, ".generated/eporner-performer-snapshot.json"), "utf8"));
  } catch {
    // An unavailable API snapshot does not prevent a static build.
  }
  const epornerVideos = (performerSnapshot.videos ?? []).filter((video) => video?.id && video?.title && video?.embed).map((video) => ({
    pagePath: `/discover/video/?id=${encodeURIComponent(video.id)}`,
    title: video.title,
    description: `${video.title}${video.pornstars?.length ? ` — featuring ${video.pornstars.map((person) => person.name).join(", ")}` : ""}. External adult video; playback is age-gated.`,
    playerUrl: video.embed,
    durationSeconds: video.length_sec,
    categories: [],
    tags: [...new Set([...(video.pornstars ?? []).map((person) => person.name), ...String(video.keywords ?? "").split(/[,;|]/).map((tag) => tag.trim()).filter(Boolean)])],
  }));
  const videoSitemap = buildVideoSitemap({ videos: [...videos, ...epornerVideos] });
  const videoSitemapPath = path.join(ROOT, "public/video-sitemap.xml");
  if (videoSitemap) {
    await writeFile(videoSitemapPath, videoSitemap);
  } else {
    // Do not leave a stale or empty sitemap for Search Console to fetch.
    await rm(videoSitemapPath, { force: true });
  }
  console.log(`Generated ${videos.length} curated video pages and ${categories.length} categories; video sitemap ${videoSitemap ? "generated" : "omitted because no complete video entries are available"}.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await generate();
}
