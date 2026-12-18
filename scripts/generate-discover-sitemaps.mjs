#!/usr/bin/env node
/** Generate static video sitemap XML exclusively from the site-owned curated catalog. */
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE_URL = (process.env.NEXT_PUBLIC_SITE_URL ?? "https://nova.hyper.co.ke").replace(/\/$/, "");
const GATED_THUMBNAIL_URL = `${SITE_URL}/discover-preview-gated.svg`;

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
    performerUrls: performers.map((performer) => `${siteUrl}/discover/pornstars/profile/?id=${encodeURIComponent(performer.id)}`),
    videoCount: videos.length,
    performerCount: performers.length,
  };
}

export function buildVideoSitemap({ siteUrl = SITE_URL, videos = [] }) {
  const entries = videos.map((video) => {
    const tags = [...new Set([...(video.categories ?? []), ...(video.tags ?? [])])].slice(0, 32);
    const lines = [
      "  <url>",
      `    <loc>${xmlEscape(video.pagePath ? `${siteUrl}${video.pagePath}` : `${siteUrl}/discover/video/${video.slug}/`)}</loc>`,
      "    <video:video>",
      `      <video:thumbnail_loc>${xmlEscape(GATED_THUMBNAIL_URL)}</video:thumbnail_loc>`,
      `      <video:title>${xmlEscape(video.title.slice(0, 100))}</video:title>`,
      `      <video:description>${xmlEscape(video.description.slice(0, 500))}</video:description>`,
    ];
    if (video.playerUrl) lines.push(`      <video:player_loc allow_embed="yes">${xmlEscape(video.playerUrl)}</video:player_loc>`);
    if (video.durationSeconds) lines.push(`      <video:duration>${video.durationSeconds}</video:duration>`);
    lines.push("      <video:family_friendly>no</video:family_friendly>");
    for (const category of video.categories.slice(0, 1)) lines.push(`      <video:category>${xmlEscape(category)}</video:category>`);
    for (const tag of tags) lines.push(`      <video:tag>${xmlEscape(tag.slice(0, 256))}</video:tag>`);
    lines.push("      <video:live>no</video:live>", "    </video:video>", "  </url>");
    return lines.join("\n");
  });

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
  await writeFile(path.join(ROOT, "public/video-sitemap.xml"), buildVideoSitemap({ videos: [...videos, ...epornerVideos] }));
  console.log(`Generated ${videos.length} curated video pages, ${categories.length} categories, and sitemap entries for ${epornerVideos.length} API videos.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  await generate();
}
