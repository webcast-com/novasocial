import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildVideoSitemap } from "../generate-discover-sitemaps.mjs";
import { absoluteUrl, getBasePath, getSiteUrl, internalHref } from "./site-url.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
export const SITE_URL = getSiteUrl();
export const BASE_PATH = getBasePath();
export { absoluteUrl, internalHref };
const siteUrl = new URL(SITE_URL);
export const AGE_KEY = "vibepulse:18-confirmed";

export function escapeHtml(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function xmlEscape(value) {
  return escapeHtml(value).replaceAll("&#39;", "&apos;");
}

export function jsonLd(value) {
  return JSON.stringify(value).replaceAll("<", "\\u003c");
}

export function safeRoutePath(routePath) {
  if (
    typeof routePath !== "string" ||
    !routePath.startsWith("/") ||
    routePath.startsWith("//") ||
    routePath.includes("//") ||
    /[\\\s?#\u0000-\u001f]/.test(routePath) ||
    routePath.split("/").includes("..")
  ) return null;
  return routePath;
}

export function routeFilePath(outDir, routePath) {
  const safe = safeRoutePath(routePath);
  if (!safe) return null;
  return path.join(outDir, ...safe.split("/").filter(Boolean), "index.html");
}

export async function writeRouteHtml(outDir, routePath, html) {
  const filePath = routeFilePath(outDir, routePath);
  if (!filePath) throw new Error(`Unsafe generated route: ${routePath}`);
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, html);
  return filePath;
}

/** Looks the page up without opening it. The route audit asks for every page at once,
 *  and reading thousands of them at the same time takes more memory than Node may use. */
export async function routeFileExists(outDir, routePath) {
  const filePath = routeFilePath(outDir, routePath);
  if (!filePath) return false;
  try {
    return (await stat(filePath)).isFile();
  } catch {
    return false;
  }
}

export async function readJson(filePath) {
  try {
    return JSON.parse(await readFile(filePath, "utf8"));
  } catch {
    return null;
  }
}

export async function writeJson(filePath, value) {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(value, null, 2)}\n`);
}

// Reference /watch/<id>/ URLs map to a first-party, ID-based external route.
// No title-derived external slug is ever inferred from a listing.
export function externalVideoPath(id) {
  const value = String(id ?? "");
  return /^[A-Za-z0-9]{11}$/.test(value) ? `/discover/external/video/${encodeURIComponent(value)}/` : "";
}

export function legacyVideoPath(id) {
  const value = String(id ?? "");
  return /^[A-Za-z0-9]{11}$/.test(value) ? `/discover/video/?id=${encodeURIComponent(value)}` : "";
}

export function externalCategoryPath(slug, page = 1) {
  const safeSlug = String(slug);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(safeSlug) || !Number.isInteger(page) || page < 1) return "";
  return page === 1
    ? `/discover/external/category/${safeSlug}/`
    : `/discover/external/category/${safeSlug}/page/${page}/`;
}

export function keywordPath(slug) {
  const safeSlug = String(slug ?? "");
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(safeSlug) ? `/discover/external/keyword/${safeSlug}/` : "";
}

export function browsePath(slug = "") {
  if (!slug) return "/discover/external/browse/";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return "";
  return `/discover/external/browse/${slug}/`;
}

export function sortPath(order) {
  const value = String(order ?? "");
  const allowed = new Set(["latest", "longest", "shortest", "top-rated", "most-popular", "top-weekly", "top-monthly"]);
  return allowed.has(value) ? `/discover/external/videos/${value}/` : "";
}

export function performerPath(id) {
  const numericId = Number(id);
  return Number.isInteger(numericId) && numericId > 0
    ? `/discover/pornstars/profile/${numericId}/`
    : "";
}

export function performerQueryPath(performer) {
  const numericId = Number(performer?.id);
  if (!Number.isInteger(numericId) || numericId <= 0 || !performer?.name) return "";
  const params = new URLSearchParams({ id: String(numericId), name: String(performer.name), source: String(performer.url || "") });
  if (performer.gender) params.set("gender", String(performer.gender));
  if (Number.isFinite(Number(performer.videos))) params.set("videos", String(performer.videos));
  if (Number.isFinite(Number(performer.photos))) params.set("photos", String(performer.photos));
  return `/discover/pornstars/profile/?${params}`;
}

const ageGateScript = `<script>
(() => {
  const key = ${JSON.stringify(AGE_KEY)};
  const loadMedia = () => {
    document.querySelectorAll("[data-age-media]:not([data-age-loaded])").forEach((node) => {
      const src = node.dataset.mediaSrc;
      if (!src) return;
      node.dataset.ageLoaded = "true";
      if (node.dataset.ageMedia === "player") {
        const frame = document.createElement("iframe");
        frame.src = src;
        frame.title = node.dataset.title || "Video player";
        frame.allow = "fullscreen; autoplay; encrypted-media; picture-in-picture";
        frame.allowFullscreen = true;
        frame.referrerPolicy = "strict-origin-when-cross-origin";
        frame.className = node.className;
        node.replaceWith(frame);
      } else {
        const image = document.createElement("img");
        image.src = src;
        image.alt = node.dataset.title || "";
        image.loading = "lazy";
        image.className = node.className;
        node.replaceWith(image);
      }
    });
  };
  document.querySelectorAll("[data-age-confirm]").forEach((button) => {
    button.addEventListener("click", () => {
      try { window.localStorage.setItem(key, "1"); } catch { /* storage is optional */ }
      loadMedia();
      button.remove();
    });
  });
  try { if (window.localStorage.getItem(key) === "1") loadMedia(); } catch { /* keep the gate closed */ }
})();
</script>`;

const styles = `
:root{color-scheme:dark;font-family:Inter,ui-sans-serif,system-ui,sans-serif;background:#020617;color:#e2e8f0}
*{box-sizing:border-box}body{margin:0;background:#020617;color:#e2e8f0}a{color:#a5b4fc;text-decoration:none}a:hover{color:#e0e7ff}
header,nav,main,footer{max-width:1180px;margin:auto;padding:18px}header{display:flex;justify-content:space-between;gap:16px;align-items:center}
.brand{font-weight:900;color:#fff;font-size:1.25rem}.muted{color:#94a3b8}.notice{border:1px solid #9f123866;background:#4c051955;padding:14px;border-radius:14px;margin:16px 0}
.button,button{display:inline-block;border:0;border-radius:10px;background:#e11d48;color:#fff;padding:11px 16px;font-weight:800;cursor:pointer}.secondary{background:#1e293b;border:1px solid #334155}
.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px;margin:18px 0}.card{border:1px solid #334155;background:#0f172a;border-radius:14px;padding:14px;min-width:0;overflow:hidden}.card h2,.card h3{color:#f1f5f9;font-size:1rem;line-height:1.35;margin:0 0 8px}.meta{color:#94a3b8;font-size:.85rem}
.preview{aspect-ratio:16/9;background:#000;border-radius:10px;overflow:hidden;display:grid;place-items:center;text-align:center;margin-bottom:10px}.preview img,.player img{width:100%;height:100%;object-fit:cover}.player{position:relative;aspect-ratio:16/9;background:#000;border-radius:16px;overflow:hidden;display:grid;place-items:center;text-align:center;padding:20px;margin:18px 0}.player iframe,.player img{width:100%;height:100%;object-fit:cover;border:0}.tags{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.tag{border:1px solid #4f46e5;background:#312e8155;padding:5px 9px;border-radius:999px;font-size:.8rem}
.pagination{display:flex;gap:10px;flex-wrap:wrap;margin:18px 0}.pagination a,.pagination span{border:1px solid #334155;padding:7px 11px;border-radius:8px}footer{border-top:1px solid #1e293b;color:#64748b;font-size:.85rem;margin-top:30px}
@media(max-width:600px){header{align-items:flex-start;flex-direction:column}main{padding:14px}.grid{grid-template-columns:repeat(auto-fill,minmax(150px,1fr))}}
`;

export function pageShell({ title, description, path: routePath, body, structuredData = [] }) {
  const safe = safeRoutePath(routePath);
  if (!safe) throw new Error(`Unsafe page route: ${routePath}`);
  const canonical = absoluteUrl(safe);
  const data = Array.isArray(structuredData) ? structuredData : [structuredData];
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${escapeHtml(title)}</title><meta name="description" content="${escapeHtml(description)}"><meta name="robots" content="index,follow,max-image-preview:large"><meta name="rating" content="RTA-5042-1996-1400-1577-RTA">
<link rel="canonical" href="${escapeHtml(canonical)}"><link rel="alternate" hreflang="en" href="${escapeHtml(canonical)}"><link rel="alternate" hreflang="x-default" href="${escapeHtml(canonical)}">
<meta property="og:title" content="${escapeHtml(title)}"><meta property="og:description" content="${escapeHtml(description)}"><meta property="og:url" content="${escapeHtml(canonical)}"><meta property="og:type" content="website">
<link rel="icon" href="${escapeHtml(internalHref("/favicon.svg"))}" type="image/svg+xml"><style>${styles}</style>
${data.filter(Boolean).map((item) => `<script type="application/ld+json">${jsonLd(item)}</script>`).join("\n")}
</head><body><header><a class="brand" href="${escapeHtml(internalHref("/"))}">VibePulse</a><nav aria-label="Discover"><a href="${escapeHtml(internalHref("/discover/"))}">Discover</a> · <a href="${escapeHtml(internalHref("/discover/pornstars/"))}">Performers</a> · <a href="${escapeHtml(internalHref("/discover/external/category/"))}">Categories</a></nav></header>
${body}${ageGateScript}<footer>External catalog metadata is supplied by Eporner. VibePulse does not host or moderate the source media. Adults only, 18+.</footer></body></html>`;
}

function gatedPreview(video) {
  const src = video.default_thumb?.src || "";
  return `<div class="preview"${src ? ` data-age-media="image" data-media-src="${escapeHtml(src)}"` : ""} data-title="${escapeHtml(video.title)}"><span class="muted">18+ preview</span></div>`;
}

export function videoGrid(videos) {
  if (!Array.isArray(videos) || !videos.length) return '<p class="muted">No snapshot listings are available for this page.</p>';
  return `<div class="grid">${videos.map((video) => `<article class="card"><a href="${escapeHtml(internalHref(externalVideoPath(video.id)))}">${gatedPreview(video)}<h2>${escapeHtml(video.title)}</h2></a><p class="meta">${Number(video.views || 0).toLocaleString("en")} views${video.length_min ? ` · ${escapeHtml(video.length_min)}` : ""}</p></article>`).join("")}</div>`;
}

export function videoDetailBody(video, { knownPerformers = new Set() } = {}) {
  const categories = Array.isArray(video.categories) ? video.categories : [];
  const performers = Array.isArray(video.pornstars) ? video.pornstars : [];
  const performerLinks = performers.map((person) => {
    if (knownPerformers.has(Number(person.id))) {
      const href = performerPath(person.id);
      return `<a class="tag" href="${escapeHtml(internalHref(href))}">${escapeHtml(person.name)}</a>`;
    }
    if (person.url) {
      const params = new URLSearchParams({ id: String(person.id), name: person.name, source: person.url });
      return `<a class="tag" href="${escapeHtml(internalHref(`/discover/pornstars/profile/?${params}`))}">${escapeHtml(person.name)}</a>`;
    }
    return `<span class="tag">${escapeHtml(person.name)}</span>`;
  }).join("");
  const categoryLinks = categories.map((category) => `<a class="tag" href="${escapeHtml(internalHref(externalCategoryPath(category.slug)))}">${escapeHtml(category.name)}</a>`).join("");
  const description = `${video.title}. External adult video; playback and previews require age confirmation.`;
  const structuredData = [{
    "@context": "https://schema.org",
    "@type": "VideoObject",
    name: video.title,
    description,
    thumbnailUrl: [video.default_thumb?.src || absoluteUrl("/discover-preview-gated.svg")],
    ...(video.added && Number.isFinite(Date.parse(video.added)) ? { uploadDate: new Date(video.added).toISOString() } : {}),
    ...(Number(video.length_sec) > 0 ? { duration: `PT${Math.floor(Number(video.length_sec))}S` } : {}),
    embedUrl: video.embed,
    contentUrl: video.url,
    isFamilyFriendly: false,
    mainEntityOfPage: absoluteUrl(externalVideoPath(video.id)),
  }];
  const body = `<main><p class="muted">External video · 18+</p><h1>${escapeHtml(video.title)}</h1>
  <div class="notice"><strong>18+ playback gate</strong><p class="muted">The player and previews are not loaded until you confirm your age.</p><button type="button" data-age-confirm>I am 18+ — load player</button></div>
  <div class="player" data-age-media="player" data-media-src="${escapeHtml(video.embed)}" data-title="${escapeHtml(video.title)}"><span class="muted">Confirm your age to load the embedded player.</span></div>
  <p><a class="button secondary" href="${escapeHtml(video.url)}" target="_blank" rel="noreferrer nofollow">Open on Eporner</a></p>
  ${performerLinks ? `<nav class="tags" aria-label="Featured performers">${performerLinks}</nav>` : ""}${categoryLinks ? `<nav class="tags" aria-label="Video categories">${categoryLinks}</nav>` : ""}
  <p class="meta">${Number(video.views || 0).toLocaleString("en")} views${video.length_min ? ` · ${escapeHtml(video.length_min)}` : ""}${video.added ? ` · Added ${escapeHtml(video.added)}` : ""}</p>
  <p><a href="${escapeHtml(internalHref("/discover/"))}">Back to Discover</a></p></main>`;
  return { body, structuredData, description };
}

export function listingPage({ title, description, path: routePath, heading, videos, structuredData = [], pager = "" }) {
  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: heading,
    numberOfItems: videos.length,
    itemListElement: videos.map((video, index) => ({ "@type": "ListItem", position: index + 1, url: absoluteUrl(externalVideoPath(video.id)), name: video.title })),
  };
  const body = `<main><p class="muted">External catalog · 18+</p><h1>${escapeHtml(heading)}</h1><p class="muted">${escapeHtml(description)}</p><div class="notice">Titles and metadata are third-party catalog data. Previews and playback require age confirmation.</div>${videoGrid(videos)}${pager}</main>`;
  return pageShell({ title, description, path: routePath, body, structuredData: [...structuredData, itemList] });
}

/** Add or replace one static section without replacing the exported React app. */
export async function injectIntoPage(filePath, slot, section) {
  let html;
  try {
    html = await readFile(filePath, "utf8");
  } catch {
    return false;
  }
  const start = `<!-- eporner-slot:start:${slot} -->`;
  const end = `<!-- eporner-slot:end:${slot} -->`;
  const block = `${start}<section data-eporner-slot="${escapeHtml(slot)}">${section}</section>${end}`;
  const startIndex = html.indexOf(start);
  const endIndex = html.indexOf(end);
  if (startIndex >= 0 && endIndex > startIndex) {
    html = `${html.slice(0, startIndex)}${block}${html.slice(endIndex + end.length)}`;
  } else {
    const mainEnd = html.lastIndexOf("</main>");
    const bodyEnd = html.lastIndexOf("</body>");
    const insertion = mainEnd >= 0 ? mainEnd : bodyEnd;
    if (insertion < 0) return false;
    html = `${html.slice(0, insertion)}${block}${html.slice(insertion)}`;
  }
  await writeFile(filePath, html);
  return true;
}

export async function injectIntoHead(filePath, slot, section) {
  let html;
  try {
    html = await readFile(filePath, "utf8");
  } catch {
    return false;
  }
  const start = `<!-- eporner-head:start:${slot} -->`;
  const end = `<!-- eporner-head:end:${slot} -->`;
  const block = `${start}${section}${end}`;
  const startIndex = html.indexOf(start);
  const endIndex = html.indexOf(end);
  if (startIndex >= 0 && endIndex > startIndex) html = `${html.slice(0, startIndex)}${block}${html.slice(endIndex + end.length)}`;
  else {
    const headEnd = html.lastIndexOf("</head>");
    if (headEnd < 0) return false;
    html = `${html.slice(0, headEnd)}${block}${html.slice(headEnd)}`;
  }
  await writeFile(filePath, html);
  return true;
}

function sitemapHeader() {
  return '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">';
}

function excludedSitemapUrl(loc) {
  return /\/discover\/external\/category\/(?:teens|teen)(?:\/|\?)/.test(loc);
}

function validLastModified(value) {
  if (!value) return "";
  const date = value instanceof Date ? value : new Date(value);
  return Number.isFinite(date.getTime()) ? date.toISOString().slice(0, 10) : "";
}

function routePathFromLocation(parsed) {
  const basePath = siteUrl.pathname.replace(/\/+$/, "");
  if (basePath && parsed.pathname !== basePath && !parsed.pathname.startsWith(`${basePath}/`)) return null;
  const routePath = parsed.pathname.slice(basePath.length) || "/";
  return `${routePath}${parsed.search}`;
}

function isCompatibilityQueryRoute(routePath) {
  const parsed = new URL(routePath, siteUrl);
  const pathname = parsed.pathname;
  if (parsed.searchParams.get("id") && /^\/discover\/video\/$/.test(pathname)) {
    return /^[A-Za-z0-9]{11}$/.test(parsed.searchParams.get("id"));
  }
  if (parsed.searchParams.get("id") && /^\/discover\/pornstars\/profile\/$/.test(pathname)) {
    return Number.isInteger(Number(parsed.searchParams.get("id"))) && Number(parsed.searchParams.get("id")) > 0;
  }
  const category = pathname.match(/^\/discover\/external\/category\/([a-z0-9]+(?:-[a-z0-9]+)*)\/$/);
  return Boolean(category && !["teens", "teen"].includes(category[1]) && (parsed.searchParams.has("page") || parsed.searchParams.has("order")));
}

/**
 * Merge only same-origin URLs backed by an exported file. Existing query
 * compatibility links are retained only for the established video, performer,
 * and category shells; new entries are always permanent static routes.
 */
export async function mergeSitemap(filePath, entries = [], { outDir = path.dirname(filePath) } = {}) {
  let existing = "";
  try {
    existing = await readFile(filePath, "utf8");
  } catch {
    // A missing sitemap is initialized with the home page below.
  }
  const blocks = new Map();
  for (const match of existing.matchAll(/<url>[\s\S]*?<\/url>/g)) {
    const block = match[0];
    const loc = block.match(/<loc>([^<]+)<\/loc>/)?.[1];
    if (!loc || excludedSitemapUrl(loc)) continue;
    let parsed;
    let routePath;
    try {
      parsed = new URL(loc.replaceAll("&amp;", "&"));
      if (parsed.origin !== siteUrl.origin || parsed.protocol !== "https:") continue;
      routePath = routePathFromLocation(parsed);
    } catch {
      continue;
    }
    if (!routePath) continue;
    const staticPath = routePath.split("?")[0];
    if (parsed.search) {
      if (!isCompatibilityQueryRoute(routePath) || !(await routeFileExists(outDir, staticPath))) continue;
    } else if (!safeRoutePath(staticPath) || excludedSitemapUrl(staticPath) || !(await routeFileExists(outDir, staticPath))) {
      continue;
    }
    blocks.set(parsed.toString(), block);
  }
  const homeUrl = absoluteUrl("/");
  if (!blocks.has(homeUrl) && (await routeFileExists(outDir, "/"))) {
    blocks.set(homeUrl, `  <url><loc>${xmlEscape(homeUrl)}</loc><changefreq>daily</changefreq><priority>1.0</priority></url>`);
  }
  for (const entry of entries) {
    const routePath = safeRoutePath(entry.path || entry.url);
    if (!routePath || excludedSitemapUrl(routePath)) continue;
    if (outDir && !(await routeFileExists(outDir, routePath))) continue;
    const loc = absoluteUrl(routePath);
    if (blocks.has(loc)) continue;
    const lastmod = validLastModified(entry.lastModified);
    blocks.set(loc, `  <url><loc>${xmlEscape(loc)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ""}<changefreq>${xmlEscape(entry.changeFrequency || "weekly")}</changefreq><priority>${xmlEscape(entry.priority || "0.5")}</priority></url>`);
  }
  const xml = `${sitemapHeader()}\n${[...blocks.values()].join("\n")}\n</urlset>\n`;
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, xml);
  return [...blocks.keys()];
}

export async function writeVideoSitemap({ outDir, publicDir = null, videos }) {
  const xml = buildVideoSitemap({ siteUrl: absoluteUrl("/").replace(/\/$/, ""), videos });
  const targets = [path.join(outDir, "video-sitemap.xml"), ...(publicDir ? [path.join(publicDir, "video-sitemap.xml")] : [])];
  if (!xml) {
    await Promise.all(targets.map((target) => rm(target, { force: true })));
    return false;
  }
  await Promise.all(targets.map(async (target) => {
    await mkdir(path.dirname(target), { recursive: true });
    await writeFile(target, xml);
  }));
  return true;
}

export async function updateRobots(outDir) {
  const filePath = path.join(outDir, "robots.txt");
  let existing = "";
  try {
    existing = await readFile(filePath, "utf8");
  } catch {
    existing = "User-agent: *\nAllow: /\n";
  }
  const lines = existing.split(/\r?\n/).filter((line) => {
    const trimmed = line.trim();
    // Googlebot ignores the non-standard Host directive. Remove it when
    // finalizing an older export instead of preserving the Search Console warning.
    return trimmed && !/^Sitemap\s*:/i.test(trimmed) && !/^Host\s*:/i.test(trimmed);
  });
  lines.push(`Sitemap: ${absoluteUrl("/sitemap.xml")}`);
  try {
    await readFile(path.join(outDir, "video-sitemap.xml"), "utf8");
    lines.push(`Sitemap: ${absoluteUrl("/video-sitemap.xml")}`);
  } catch {
    // The video sitemap is intentionally absent when no complete entries exist.
  }
  await writeFile(filePath, `${lines.join("\n")}\n`);
}
