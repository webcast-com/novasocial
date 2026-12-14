// Stock video library — royalty-free clips from Pexels and Pixabay.
//
// Why a client and not a route handler: the site is a static export (`output:
// "export"`), so there is no Node process to hold a secret. Both providers issue
// free, quota-limited API keys, and `NEXT_PUBLIC_*` values are inlined at build
// time — which means the key below is visible in the bundle. That is an accepted
// trade for a free stock key (rotate it in the provider dashboard if it is ever
// abused); if this ever grows into paid or private data, move the call into a
// Supabase Edge Function and keep the key server-side.
//
// Quotas (at the time of writing): Pexels 200 requests/hour, Pixabay 100
// requests/60 s. `searchStockVideos` therefore memoises responses for 30 minutes
// in memory and in `sessionStorage`, and the picker debounces typing.
//
// Attribution: both licences ask for credit where practical, so every clip
// carries its creator and a link back to the provider page. `stockPostContent`
// writes that line into the post body.

export type StockProvider = "pexels" | "pixabay";
export type StockOrientation = "portrait" | "landscape";

/** One playable, attributable stock clip. */
export interface StockVideo {
  /** Namespaced id: `pexels:123456`. */
  id: string;
  provider: StockProvider;
  providerLabel: string;
  title: string;
  /** Creator name, as shown in the credit line. */
  creditName: string;
  /** Creator profile, when the provider exposes one. */
  creditUrl: string;
  /** Provider page for the clip — the canonical link back. */
  pageUrl: string;
  /** Direct progressive MP4 that a plain `<video src>` can play. */
  videoUrl: string;
  /** Poster frame, when the provider supplies one. */
  posterUrl: string | null;
  durationSeconds: number | null;
  width: number;
  height: number;
}

export interface StockSearchResult {
  videos: StockVideo[];
  page: number;
  totalResults: number | null;
  hasMore: boolean;
}

export interface StockSearchOptions {
  provider?: StockProvider;
  query?: string;
  orientation?: StockOrientation;
  page?: number;
  perPage?: number;
  signal?: AbortSignal;
}

/** Error with a message that is already safe to show to a member. */
export class StockVideoError extends Error {
  readonly status: number;

  constructor(message: string, status = 0) {
    super(message);
    this.name = "StockVideoError";
    this.status = status;
  }
}

interface StockFile {
  url: string;
  width: number;
  height: number;
}

const PROVIDER_META: Record<
  StockProvider,
  { label: string; siteUrl: string; docsUrl: string; keyName: string }
> = {
  pexels: {
    label: "Pexels",
    siteUrl: "https://www.pexels.com/videos/",
    docsUrl: "https://www.pexels.com/api/",
    keyName: "NEXT_PUBLIC_PEXELS_API_KEY",
  },
  pixabay: {
    label: "Pixabay",
    siteUrl: "https://pixabay.com/videos/",
    docsUrl: "https://pixabay.com/api/docs/",
    keyName: "NEXT_PUBLIC_PIXABAY_API_KEY",
  },
};

// Read with `??` + trim: an unset repository variable arrives as "" in CI, and
// `??` alone would treat that empty string as a real key.
const API_KEYS: Record<StockProvider, string> = {
  pexels: (process.env.NEXT_PUBLIC_PEXELS_API_KEY ?? "").trim(),
  pixabay: (process.env.NEXT_PUBLIC_PIXABAY_API_KEY ?? "").trim(),
};

const PEXELS_ENDPOINT = "https://api.pexels.com/videos";
const PIXABAY_ENDPOINT = "https://pixabay.com/api/videos/";
const CACHE_PREFIX = "vibepulse:stock:v1:";
const CACHE_TTL_MS = 30 * 60 * 1000;

const memoryCache = new Map<string, { expires: number; value: StockSearchResult }>();

export function providerLabel(provider: StockProvider): string {
  return PROVIDER_META[provider].label;
}

export function providerKeyName(provider: StockProvider): string {
  return PROVIDER_META[provider].keyName;
}

export function providerDocsUrl(provider: StockProvider): string {
  return PROVIDER_META[provider].docsUrl;
}

/** Providers that actually have a key in this build, in preference order. */
export function stockProviders(): StockProvider[] {
  return (Object.keys(PROVIDER_META) as StockProvider[]).filter(
    (provider) => API_KEYS[provider].length > 0
  );
}

export function hasStockProvider(): boolean {
  return stockProviders().length > 0;
}

/** First configured provider, or `null` when the feature is switched off. */
export function defaultStockProvider(): StockProvider | null {
  return stockProviders()[0] ?? null;
}

// ---------------------------------------------------------------------------
// Mapping — pure functions, so they can be exercised without the network
// ---------------------------------------------------------------------------

function toPositiveInt(value: unknown): number {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : 0;
}

/** Turn provider tag lists into a human title, e.g. "Ocean waves at sunset". */
export function stockTitleFromTags(tags: unknown, fallback = "Stock video clip"): string {
  const list = Array.isArray(tags)
    ? tags.map((tag) => String(tag))
    : typeof tags === "string"
      ? tags.split(",")
      : [];
  const words = list
    .map((tag) => tag.trim().toLowerCase())
    .filter((tag) => tag.length > 0 && tag.length <= 24)
    .slice(0, 3);
  if (words.length === 0) return fallback;
  const phrase = words.join(", ");
  const title = phrase.charAt(0).toUpperCase() + phrase.slice(1);
  return title.length > 90 ? `${title.slice(0, 87)}...` : title;
}

/**
 * Choose a file a browser can stream: right orientation first, then the
 * smallest rendition that is still at least 720 px wide (so reels look sharp
 * without pulling a 4K master over a mobile connection).
 */
export function pickBestFile(
  files: StockFile[] | undefined,
  orientation: StockOrientation = "portrait"
): StockFile | null {
  const usable = (files ?? []).filter(
    (file) => file && typeof file.url === "string" && file.url.length > 0 && file.width > 0 && file.height > 0
  );
  if (usable.length === 0) return null;

  const oriented = usable.filter((file) =>
    orientation === "portrait" ? file.height >= file.width : file.width > file.height
  );
  const pool = oriented.length > 0 ? oriented : usable;
  const ascending = [...pool].sort((a, b) => a.width - b.width);
  return ascending.find((file) => file.width >= 720) ?? ascending[ascending.length - 1];
}

/** Pexels `video_files[]` → the single file we will play. */
export function pickPexelsFile(
  files: unknown,
  orientation: StockOrientation = "portrait"
): StockFile | null {
  const candidates = (Array.isArray(files) ? files : [])
    .filter((file) => {
      if (!file || typeof file !== "object") return false;
      const entry = file as Record<string, unknown>;
      const type = typeof entry.file_type === "string" ? entry.file_type : "";
      // Mirrors, HLS, and anything not MP4 cannot go straight into <video src>.
      return type === "" || type.includes("mp4");
    })
    .map((file) => {
      const entry = file as Record<string, unknown>;
      return {
        url: typeof entry.link === "string" ? entry.link : "",
        width: toPositiveInt(entry.width),
        height: toPositiveInt(entry.height),
      };
    });
  return pickBestFile(candidates, orientation);
}

/** Pixabay `videos{}` → the single file we will play. */
export function pickPixabayFile(
  videos: unknown,
  orientation: StockOrientation = "portrait"
): StockFile | null {
  if (!videos || typeof videos !== "object") return null;
  const candidates = Object.values(videos as Record<string, unknown>).map((value) => {
    const entry = (value ?? {}) as Record<string, unknown>;
    return {
      url: typeof entry.url === "string" ? entry.url : "",
      width: toPositiveInt(entry.width),
      height: toPositiveInt(entry.height),
    };
  });
  return pickBestFile(candidates, orientation);
}

/** One Pexels video object → `StockVideo`, or `null` when it is not playable. */
export function mapPexelsVideo(
  raw: unknown,
  orientation: StockOrientation = "portrait"
): StockVideo | null {
  if (!raw || typeof raw !== "object") return null;
  const video = raw as Record<string, unknown>;
  const id = toPositiveInt(video.id);
  const file = pickPexelsFile(video.video_files, orientation);
  if (!id || !file) return null;

  const user = (video.user ?? {}) as Record<string, unknown>;
  const creditName = typeof user.name === "string" && user.name.trim() ? user.name.trim() : "Pexels creator";
  const pageUrl =
    typeof video.url === "string" && video.url ? video.url : `https://www.pexels.com/video/${id}/`;

  return {
    id: `pexels:${id}`,
    provider: "pexels",
    providerLabel: "Pexels",
    title: stockTitleFromTags(video.tags),
    creditName,
    creditUrl: typeof user.url === "string" && user.url ? user.url : pageUrl,
    pageUrl,
    videoUrl: file.url,
    posterUrl: typeof video.image === "string" && video.image ? video.image : null,
    durationSeconds: toPositiveInt(video.duration) || null,
    width: file.width,
    height: file.height,
  };
}

/** One Pixabay hit → `StockVideo`, or `null` when it is not playable. */
export function mapPixabayVideo(
  raw: unknown,
  orientation: StockOrientation = "portrait"
): StockVideo | null {
  if (!raw || typeof raw !== "object") return null;
  const hit = raw as Record<string, unknown>;
  const id = toPositiveInt(hit.id);
  const file = pickPixabayFile(hit.videos, orientation);
  if (!id || !file) return null;

  const creditName = typeof hit.user === "string" && hit.user.trim() ? hit.user.trim() : "Pixabay creator";
  const pageUrl = typeof hit.pageURL === "string" && hit.pageURL ? hit.pageURL : `https://pixabay.com/videos/id-${id}/`;
  const userId = toPositiveInt(hit.user_id);

  return {
    id: `pixabay:${id}`,
    provider: "pixabay",
    providerLabel: "Pixabay",
    title: stockTitleFromTags(hit.tags),
    creditName,
    creditUrl: userId
      ? `https://pixabay.com/users/${encodeURIComponent(creditName.toLowerCase().replace(/\s+/g, "-"))}-${userId}/`
      : pageUrl,
    pageUrl,
    videoUrl: file.url,
    // Pixabay's video API returns no poster frame; the picker falls back to a
    // gradient tile and the reel's own first frame.
    posterUrl: null,
    durationSeconds: toPositiveInt(hit.duration) || null,
    width: file.width,
    height: file.height,
  };
}

// ---------------------------------------------------------------------------
// Caching
// ---------------------------------------------------------------------------

function readCache(key: string): StockSearchResult | null {
  const hit = memoryCache.get(key);
  if (hit) {
    if (hit.expires > Date.now()) return hit.value;
    memoryCache.delete(key);
  }
  if (typeof window === "undefined") return null;
  try {
    const raw = window.sessionStorage.getItem(CACHE_PREFIX + key);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { expires: number; value: StockSearchResult };
    if (!parsed?.expires || parsed.expires <= Date.now()) {
      window.sessionStorage.removeItem(CACHE_PREFIX + key);
      return null;
    }
    memoryCache.set(key, parsed);
    return parsed.value;
  } catch {
    return null;
  }
}

function writeCache(key: string, value: StockSearchResult): void {
  const entry = { expires: Date.now() + CACHE_TTL_MS, value };
  memoryCache.set(key, entry);
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(CACHE_PREFIX + key, JSON.stringify(entry));
  } catch {
    // Quota or private mode — the in-memory copy still serves this session.
  }
}

// ---------------------------------------------------------------------------
// HTTP
// ---------------------------------------------------------------------------

async function fetchJson(url: string, init: RequestInit, signal?: AbortSignal): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  const forwardAbort = () => controller.abort();
  signal?.addEventListener("abort", forwardAbort, { once: true });

  try {
    const response = await fetch(url, {
      ...init,
      signal: controller.signal,
      headers: { Accept: "application/json", ...(init.headers ?? {}) },
    });

    if (response.status === 401 || response.status === 403) {
      throw new StockVideoError(
        "The stock video API key was rejected. Check the key in your build environment and rebuild.",
        response.status
      );
    }
    if (response.status === 429) {
      throw new StockVideoError(
        "Stock video request limit reached. Wait a minute, then try again.",
        429
      );
    }
    if (!response.ok) {
      throw new StockVideoError(
        `The stock video service returned an error (${response.status}). Try again shortly.`,
        response.status
      );
    }

    return (await response.json()) as unknown;
  } catch (error) {
    if (error instanceof StockVideoError) throw error;
    if ((error as Error)?.name === "AbortError") {
      if (signal?.aborted) throw new StockVideoError("Search cancelled.");
      throw new StockVideoError("The stock video request timed out. Check your connection and try again.");
    }
    throw new StockVideoError("Could not reach the stock video service. It may be blocked on your network.");
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", forwardAbort);
  }
}

async function searchPexels(options: {
  query: string;
  orientation: StockOrientation;
  page: number;
  perPage: number;
  signal?: AbortSignal;
}): Promise<StockSearchResult> {
  const key = API_KEYS.pexels;
  if (!key) throw new StockVideoError("Pexels is not configured for this build.");

  // An empty query browses Pexels' popular feed, so the picker has a usable
  // first screen before anyone types.
  const endpoint = options.query ? `${PEXELS_ENDPOINT}/search` : `${PEXELS_ENDPOINT}/popular`;
  const url = new URL(endpoint);
  url.searchParams.set("page", String(options.page));
  url.searchParams.set("per_page", String(Math.min(Math.max(options.perPage, 1), 80)));
  url.searchParams.set("orientation", options.orientation);
  url.searchParams.set("size", "medium");
  if (options.query) url.searchParams.set("query", options.query);

  const payload = (await fetchJson(
    url.toString(),
    { headers: { Authorization: key } },
    options.signal
  )) as Record<string, unknown>;

  const videos = (Array.isArray(payload.videos) ? payload.videos : [])
    .map((video) => mapPexelsVideo(video, options.orientation))
    .filter((video): video is StockVideo => video !== null);

  return {
    videos,
    page: options.page,
    totalResults: toPositiveInt(payload.total_results) || null,
    hasMore: Boolean(payload.next_page),
  };
}

async function searchPixabay(options: {
  query: string;
  orientation: StockOrientation;
  page: number;
  perPage: number;
  signal?: AbortSignal;
}): Promise<StockSearchResult> {
  const key = API_KEYS.pixabay;
  if (!key) throw new StockVideoError("Pixabay is not configured for this build.");
  if (!options.query) {
    throw new StockVideoError("Type a search term to browse Pixabay clips.");
  }

  const url = new URL(PIXABAY_ENDPOINT);
  url.searchParams.set("key", key);
  url.searchParams.set("q", options.query);
  url.searchParams.set("page", String(options.page));
  url.searchParams.set("per_page", String(Math.min(Math.max(options.perPage, 3), 200)));
  url.searchParams.set("safesearch", "true");
  url.searchParams.set("video_type", "film");
  // Pixabay has no orientation flag; it is applied again when picking the file.
  if (options.orientation === "portrait") url.searchParams.set("orientation", "vertical");

  const payload = (await fetchJson(url.toString(), { method: "GET" }, options.signal)) as Record<
    string,
    unknown
  >;

  const hits = Array.isArray(payload.hits) ? payload.hits : [];
  const videos = hits
    .map((hit) => mapPixabayVideo(hit, options.orientation))
    .filter((video): video is StockVideo => video !== null);
  const total = toPositiveInt(payload.totalHits) || null;

  return {
    videos,
    page: options.page,
    totalResults: total,
    hasMore: total !== null ? options.page * options.perPage < total : hits.length >= options.perPage,
  };
}

/**
 * Search one provider. Throws `StockVideoError` with a member-safe `message`;
 * cached responses come back without touching the network (or the quota).
 */
export async function searchStockVideos(options: StockSearchOptions = {}): Promise<StockSearchResult> {
  const provider = options.provider ?? defaultStockProvider();
  if (!provider) {
    throw new StockVideoError("No stock video provider is configured for this build.");
  }

  const query = (options.query ?? "").trim().slice(0, 80);
  const orientation = options.orientation ?? "portrait";
  const page = Math.max(1, Math.round(options.page ?? 1));
  const perPage = Math.max(1, Math.round(options.perPage ?? 12));

  const cacheKey = `${provider}:${orientation}:${page}:${perPage}:${query.toLowerCase()}`;
  const cached = readCache(cacheKey);
  if (cached) return cached;

  const request = { query, orientation, page, perPage, signal: options.signal };
  const result =
    provider === "pexels" ? await searchPexels(request) : await searchPixabay(request);

  // Never cache an aborted request's result set for the next visitor.
  if (!options.signal?.aborted) writeCache(cacheKey, result);
  return result;
}

/** Credit caption written into the post body (both licences ask for it). */
export function stockPostContent(video: StockVideo, caption: string): string {
  const trimmed = caption.trim().slice(0, 600);
  return [
    ...(trimmed ? [trimmed, ""] : []),
    `\u{1F3AC} Stock clip: ${video.creditName} via ${video.providerLabel} \u2014 ${video.pageUrl}`,
  ].join("\n");
}

/** `83` → `1:23`, for the duration badge on each tile. */
export function formatClipDuration(seconds: number | null): string {
  if (!seconds || seconds <= 0) return "";
  const minutes = Math.floor(seconds / 60);
  const rest = Math.round(seconds % 60);
  return `${minutes}:${String(rest).padStart(2, "0")}`;
}
