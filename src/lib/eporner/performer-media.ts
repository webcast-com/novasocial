import type { GetVideoParams, SearchVideosParams } from "./client";
import type { EpornerPornstar, EpornerVideo } from "./types";

/**
 * Performer pictures are derived from videos, never from an official photo
 * album. The API does not expose album URLs, and a name search can contain
 * unrelated results, so every image must be tied to the performer by ID.
 */

export type PerformerIdentity = Pick<EpornerPornstar, "id" | "name">;
export type PerformerGalleryItemKind = "cover" | "thumbnail" | "frame";

export interface PerformerGalleryItem {
  src: string;
  videoId: string;
  title: string;
  label: string;
  kind: PerformerGalleryItemKind;
}

export interface PerformerFrame {
  src: string;
  videoId: string;
  title: string;
}

export type SearchVideos = (
  params: SearchVideosParams,
) => Promise<{ videos?: EpornerVideo[] }>;

export type GetVideo = (
  id: string,
  params?: GetVideoParams,
) => Promise<EpornerVideo | null>;

interface ImageCacheEntry {
  src: string;
  checkedAt: number;
}

const IMAGE_CACHE_KEY = "vibepulse:eporner:performer-images:v1";
const IMAGE_MISS_TTL_MS = 30 * 60 * 1000;
const IMAGE_CACHE_MAX_ENTRIES = 240;
const imageMemory = new Map<string, ImageCacheEntry>();
const frameMemory = new Map<string, string[]>();
const frameRequests = new Map<string, Promise<string[]>>();

/** Return a safe, absolute HTTPS image URL, or an empty string. */
export function imageUrl(value: unknown): string {
  let candidate = value;
  if (candidate && typeof candidate === "object") {
    const image = candidate as { src?: unknown; url?: unknown };
    candidate = image.src ?? image.url;
  }
  if (typeof candidate !== "string" || !candidate.trim()) return "";
  try {
    const url = new URL(candidate.trim());
    if (url.protocol !== "https:" || url.username || url.password) return "";
    return url.toString();
  } catch {
    return "";
  }
}

/** A video belongs to a performer only when the provider tags that exact ID. */
export function matchesPerformer(video: EpornerVideo | null | undefined, performerId: number): boolean {
  if (!video || !Number.isInteger(performerId) || performerId <= 0) return false;
  return Array.isArray(video.pornstars)
    && video.pornstars.some((person) => Number(person?.id) === performerId);
}

/** Pick the default thumbnail, or the largest available detail thumbnail. */
export function thumbnailSrc(video: EpornerVideo | null | undefined): string {
  if (!video) return "";
  const direct = imageUrl(video.default_thumb);
  if (direct) return direct;
  const candidates = Array.isArray(video.thumbs) ? [...video.thumbs] : [];
  candidates.sort((a, b) => (Number(b?.width) || 0) - (Number(a?.width) || 0));
  for (const candidate of candidates) {
    const src = imageUrl(candidate);
    if (src) return src;
  }
  return "";
}

/** Extract valid sampled frames from a video detail response. */
export function framesOf(video: EpornerVideo | null | undefined): Array<{ src: string; width: number }> {
  if (!video || !Array.isArray(video.thumbs)) return [];
  return video.thumbs
    .map((frame) => ({ src: imageUrl(frame), width: Number(frame?.width) || 0 }))
    .filter((frame) => Boolean(frame.src));
}

function readImageStore(): Record<string, ImageCacheEntry> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(IMAGE_CACHE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    return parsed as Record<string, ImageCacheEntry>;
  } catch {
    return {};
  }
}

function writeImageStore(store: Record<string, ImageCacheEntry>): void {
  if (typeof window === "undefined") return;
  try {
    const keys = Object.keys(store);
    if (keys.length > IMAGE_CACHE_MAX_ENTRIES) {
      const oldest = keys
        .sort((a, b) => (store[a]?.checkedAt ?? 0) - (store[b]?.checkedAt ?? 0))
        .slice(0, keys.length - IMAGE_CACHE_MAX_ENTRIES);
      for (const key of oldest) delete store[key];
    }
    window.sessionStorage.setItem(IMAGE_CACHE_KEY, JSON.stringify(store));
  } catch {
    // The in-memory cache still works when storage is blocked or full.
  }
}

function cachedImage(key: string): ImageCacheEntry | undefined {
  const memoryEntry = imageMemory.get(key);
  if (memoryEntry) {
    if (memoryEntry.src || Date.now() - memoryEntry.checkedAt < IMAGE_MISS_TTL_MS) return memoryEntry;
    imageMemory.delete(key);
  }

  const store = readImageStore();
  const stored = store[key];
  if (!stored || !Number.isFinite(stored.checkedAt)) return undefined;
  if (!stored.src && Date.now() - stored.checkedAt >= IMAGE_MISS_TTL_MS) {
    delete store[key];
    writeImageStore(store);
    return undefined;
  }
  if (stored.src) {
    const src = imageUrl(stored.src);
    if (!src) return undefined;
    return { ...stored, src };
  }
  return stored;
}

function rememberImage(key: string, src: string): void {
  const safeSrc = imageUrl(src);
  const entry = { src: safeSrc, checkedAt: Date.now() };
  imageMemory.set(key, entry);
  const store = readImageStore();
  store[key] = entry;
  writeImageStore(store);
}

/**
 * Resolve one directory picture with one bounded search. There is deliberately
 * no first-result fallback: an unrelated search result must never become a
 * performer's picture.
 */
export async function resolvePerformerImage(
  performer: PerformerIdentity,
  searchVideos: SearchVideos,
): Promise<string> {
  const performerId = Number(performer?.id);
  const name = String(performer?.name ?? "").trim();
  if (!Number.isInteger(performerId) || performerId <= 0 || !name) return "";

  const key = String(performerId);
  const cached = cachedImage(key);
  if (cached) return cached.src;

  try {
    const result = await searchVideos({
      query: name,
      page: 1,
      per_page: 12,
      order: "most-popular",
      thumbsize: "medium",
      thumbs: "default",
      fields: ["pornstars"],
    });
    const video = (result.videos ?? []).find((row) => matchesPerformer(row, performerId));
    const src = video ? thumbnailSrc(video) : "";
    rememberImage(key, src);
    return src;
  } catch {
    // A network error is not a permanent miss; a later visit can retry it.
    return "";
  }
}

/** Resolve a page of performers with bounded concurrency and stable IDs. */
export async function resolvePerformerImages(
  performers: PerformerIdentity[],
  searchVideos: SearchVideos,
  { limit = 24, concurrency = 4 }: { limit?: number; concurrency?: number } = {},
): Promise<Map<number, string>> {
  const queue = performers
    .filter((performer) => Number.isInteger(Number(performer?.id)) && Number(performer.id) > 0)
    .slice(0, Math.max(0, Math.floor(limit)));
  const resolved = new Map<number, string>();
  let cursor = 0;

  const worker = async () => {
    while (cursor < queue.length) {
      const performer = queue[cursor];
      cursor += 1;
      const src = await resolvePerformerImage(performer, searchVideos);
      if (src) resolved.set(Number(performer.id), src);
    }
  };

  const workers = Math.max(1, Math.min(Math.floor(concurrency), queue.length));
  await Promise.all(Array.from({ length: workers }, worker));
  return resolved;
}

/**
 * Build a display-only gallery from performer-matched listing images. The
 * cover is first, followed by fetched frames and listing thumbnails. Duplicate
 * URLs are removed so a card thumbnail is not repeated in the gallery.
 */
export function buildPerformerGallery(
  videos: EpornerVideo[],
  frames: PerformerFrame[] = [],
  { performerId, limit = 30 }: { performerId?: number; limit?: number } = {},
): PerformerGalleryItem[] {
  const safeLimit = Math.max(0, Math.floor(limit));
  if (!safeLimit) return [];
  const matchedVideos = performerId === undefined
    ? videos
    : videos.filter((video) => matchesPerformer(video, performerId));
  const output: PerformerGalleryItem[] = [];
  const seen = new Set<string>();

  const push = (item: Omit<PerformerGalleryItem, "src"> & { src: unknown }) => {
    const src = imageUrl(item.src);
    if (!src || seen.has(src) || output.length >= safeLimit) return;
    seen.add(src);
    output.push({ ...item, src });
  };

  const coverVideo = matchedVideos.find((video) => Boolean(thumbnailSrc(video)));
  if (coverVideo) {
    push({
      kind: "cover",
      src: thumbnailSrc(coverVideo),
      videoId: coverVideo.id,
      title: coverVideo.title ?? "",
      label: "Cover — listing thumbnail",
    });
  }

  for (const frame of frames) {
    const video = matchedVideos.find((row) => row.id === frame.videoId);
    // With a performer ID, never admit a frame from an unmatched listing.
    if (performerId !== undefined && !video) continue;
    const title = String(frame.title || video?.title || "").trim();
    push({
      kind: "frame",
      src: frame.src,
      videoId: frame.videoId,
      title,
      label: title ? `Frame from “${title}”` : "Frame from a listing",
    });
  }

  for (const video of matchedVideos) {
    const title = String(video.title ?? "").trim();
    push({
      kind: "thumbnail",
      src: thumbnailSrc(video),
      videoId: video.id,
      title,
      label: title ? `Listing: “${title}”` : "Listing thumbnail",
    });
    for (const frame of framesOf(video)) {
      push({
        kind: "frame",
        src: frame.src,
        videoId: video.id,
        title,
        label: title ? `Frame from “${title}”` : "Frame from a listing",
      });
    }
    if (output.length >= safeLimit) break;
  }

  return output;
}

async function fetchFrames(
  video: EpornerVideo,
  getVideo: GetVideo,
  performerId?: number,
): Promise<string[]> {
  const cacheKey = `${performerId ?? "unscoped"}:${video.id}`;
  const cached = frameMemory.get(cacheKey);
  if (cached) return cached;
  const inFlight = frameRequests.get(cacheKey);
  if (inFlight) return inFlight;

  const request = (async () => {
    try {
      // The OpenAPI schema returns only the cover for `default`; `all`
      // includes the sampled frame list used by this gallery.
      const detail = await Promise.resolve().then(() => getVideo(video.id, {
        thumbsize: "big",
        thumbs: "all",
        fields: ["pornstars"],
      }));
      if (!detail || detail.id !== video.id) return [];
      if (performerId !== undefined && !matchesPerformer(detail, performerId)) return [];
      const srcs = [...new Set(framesOf(detail).map((frame) => frame.src))];
      frameMemory.set(cacheKey, srcs);
      return srcs;
    } catch {
      // Frame details are best effort; listing thumbnails remain available.
      return [];
    } finally {
      frameRequests.delete(cacheKey);
    }
  })();
  frameRequests.set(cacheKey, request);
  return request;
}

/** Fetch sampled frames for a small, bounded set of already-matched videos. */
export async function loadGalleryFrames(
  videos: EpornerVideo[],
  getVideo: GetVideo,
  {
    performerId,
    limit = 6,
    concurrency = 3,
  }: { performerId?: number; limit?: number; concurrency?: number } = {},
): Promise<PerformerFrame[]> {
  const matchedVideos = performerId === undefined
    ? videos
    : videos.filter((video) => matchesPerformer(video, performerId));
  const queue = matchedVideos
    .filter((video) => typeof video.id === "string" && /^[A-Za-z0-9]{11}$/.test(video.id))
    .slice(0, Math.max(0, Math.floor(limit)));
  if (!queue.length) return [];

  const framesById = new Map<string, string[]>();
  let cursor = 0;
  const worker = async () => {
    while (cursor < queue.length) {
      const video = queue[cursor];
      cursor += 1;
      framesById.set(video.id, await fetchFrames(video, getVideo, performerId));
    }
  };
  const workers = Math.max(1, Math.min(Math.floor(concurrency), queue.length));
  await Promise.all(Array.from({ length: workers }, worker));

  const output: PerformerFrame[] = [];
  for (const video of queue) {
    for (const src of framesById.get(video.id) ?? []) {
      output.push({ src, videoId: video.id, title: video.title ?? "" });
    }
  }
  return output;
}

/** Clear caches for tests or an explicit media refresh. */
export function resetPerformerMediaCaches(): void {
  imageMemory.clear();
  frameMemory.clear();
  frameRequests.clear();
  if (typeof window !== "undefined") {
    try {
      window.sessionStorage.removeItem(IMAGE_CACHE_KEY);
    } catch {
      // Storage is optional.
    }
  }
}
