import { describesAbuse } from "./reel-keywords";
import type {
  EpornerCategory,
  EpornerPornstarRef,
  EpornerQuality,
  EpornerQualityLevel,
  EpornerThumbnail,
  EpornerVideo,
} from "./types";

/** Keep browser polling bounded; permanent routes still change only on deploy. */
export const LIVE_CATALOG_REFRESH_MS = 5 * 60 * 1000;
export const LIVE_CATALOG_PAGE_SIZE = 24;
export const LIVE_CATALOG_LIMIT = 12;

const VIDEO_ID = /^[A-Za-z0-9]{11}$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const QUALITY_LEVELS = new Set<EpornerQualityLevel>(["240p", "360p", "480p", "720p", "1080p", "1440p", "2160p"]);

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function text(value: unknown, maxLength: number): string {
  return typeof value === "string" || typeof value === "number" ? String(value).trim().slice(0, maxLength) : "";
}

function nonNegative(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0;
}

function isEpornerHost(hostname: string): boolean {
  return hostname === "eporner.com" || hostname.endsWith(".eporner.com");
}

function providerUrl(value: unknown, pathname: RegExp): string {
  if (typeof value !== "string" || !value.trim()) return "";
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password || !isEpornerHost(url.hostname) || !pathname.test(url.pathname)) return "";
    return url.toString();
  } catch {
    return "";
  }
}

function categoryRef(value: unknown): EpornerCategory | null {
  const category = record(value);
  if (!category) return null;
  const id = Number(category.id);
  const name = text(category.name, 120);
  const slug = typeof category.slug === "string" ? category.slug.toLowerCase() : "";
  if (!Number.isInteger(id) || id < 0 || !name || slug.length > 120 || !SLUG.test(slug) || ["teen", "teens"].includes(slug)) return null;
  const url = category.url === undefined ? "" : providerUrl(category.url, /^\/cat\//);
  if (category.url !== undefined && !url) return null;
  return { id, name, slug, url };
}

function performerRef(value: unknown): EpornerPornstarRef | null {
  const performer = record(value);
  if (!performer) return null;
  const id = Number(performer.id);
  const name = text(performer.name, 160);
  if (!Number.isInteger(id) || id <= 0 || !name) return null;
  const url = performer.url === undefined ? "" : providerUrl(performer.url, /^\/pornstar\//);
  if (performer.url !== undefined && !url) return null;
  return { id, name, url };
}

function thumbnail(value: unknown): EpornerThumbnail | null {
  const thumb = record(value);
  if (!thumb) return null;
  const size = thumb.size;
  const src = providerUrl(thumb.src, /^\//);
  const width = Number(thumb.width);
  const height = Number(thumb.height);
  if (!["small", "medium", "big"].includes(String(size)) || !src || !Number.isFinite(width) || width < 0 || !Number.isFinite(height) || height < 0) return null;
  return { size: size as EpornerThumbnail["size"], width, height, src };
}

function quality(value: unknown): EpornerQuality | undefined {
  const qualityValue = record(value);
  if (!qualityValue || typeof qualityValue.hd !== "boolean") return undefined;
  const available = Array.isArray(qualityValue.available)
    ? qualityValue.available.filter((level): level is EpornerQualityLevel => typeof level === "string" && QUALITY_LEVELS.has(level as EpornerQualityLevel))
    : [];
  return {
    max: typeof qualityValue.max === "string" ? qualityValue.max : null,
    available,
    hd: qualityValue.hd,
    fps: nonNegative(qualityValue.fps),
    vr: qualityValue.vr === true,
  };
}

/**
 * Validate provider data before it enters the browser grid. Live results use
 * the same provider/ID checks as the build-time pipeline, but tolerate optional
 * metadata so a partial listing can still be discovered safely.
 */
export function normalizeLiveVideos(value: unknown): EpornerVideo[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const output: EpornerVideo[] = [];
  for (const item of value) {
    const video = record(item);
    if (!video) continue;
    const id = typeof video.id === "string" ? video.id : "";
    const title = text(video.title, 160);
    if (!VIDEO_ID.test(id) || !title || seen.has(id)) continue;
    const url = providerUrl(video.url, new RegExp(`^/(?:video-${id}|video/${id})(?:/|$)`));
    const embed = providerUrl(video.embed, new RegExp(`^/embed/${id}/?$`));
    if (!url || !embed) continue;
    const categories = Array.isArray(video.categories)
      ? video.categories.map(categoryRef).filter((category): category is EpornerCategory => Boolean(category))
      : [];
    const pornstars = Array.isArray(video.pornstars)
      ? video.pornstars.map(performerRef).filter((performer): performer is EpornerPornstarRef => Boolean(performer))
      : [];
    const keywords = text(video.keywords, 400);
    // Same rule as the build: wording that suggests a minor or rape is never shown.
    if (describesAbuse({ title, keywords, categories })) continue;
    const defaultThumb = thumbnail(video.default_thumb) ?? undefined;
    const qualityValue = quality(video.quality);
    seen.add(id);
    output.push({
      id,
      title,
      keywords,
      views: nonNegative(video.views),
      rate: text(video.rate, 20),
      url,
      added: text(video.added, 19),
      length_sec: nonNegative(video.length_sec),
      length_min: text(video.length_min, 30),
      embed,
      categories,
      pornstars,
      ...(defaultThumb ? { default_thumb: defaultThumb } : {}),
      ...(qualityValue ? { quality: qualityValue } : {}),
    });
  }
  return output;
}

/** Newest provider results come first; retain the last good snapshot as fallback. */
export function mergeLiveVideos(incoming: EpornerVideo[], current: EpornerVideo[], limit = LIVE_CATALOG_LIMIT): EpornerVideo[] {
  if (limit <= 0) return [];
  const seen = new Set<string>();
  const output: EpornerVideo[] = [];
  for (const video of [...incoming, ...current]) {
    if (!video?.id || seen.has(video.id)) continue;
    seen.add(video.id);
    output.push(video);
    if (output.length >= Math.max(0, limit)) break;
  }
  return output;
}
