/**
 * Eporner API v2 — typed browser client.
 *
 * Wired from `scripts/eporner-api-v2.openapi.json` (OpenAPI 3.1).
 * All methods are read-only HTTP GETs and need no API key; replies are JSON.
 *
 * The site is a static export with no server, so calls go browser → Eporner
 * directly. Override the base URL with `NEXT_PUBLIC_EPORNER_API_BASE`
 * (e.g. to proxy through your own backend if the API ever blocks browser
 * CORS). Terms: https://www.eporner.com/api/v2/#terms
 */

import type {
  EpornerCategoryList,
  EpornerOembed,
  EpornerPornstarList,
  EpornerProblem,
  EpornerRemovedList,
  EpornerSearchResult,
  EpornerStatusList,
  EpornerThumbSize,
  EpornerThumbs,
  EpornerVideo,
  EpornerVideoFields,
  EpornerSearchOrder,
} from "./types";
import { describesAbuse } from "./reel-keywords";

export const EPORNER_API_BASE =
  process.env.NEXT_PUBLIC_EPORNER_API_BASE ?? "https://www.eporner.com/api/v2";

export const EPORNER_TERMS_URL = "https://www.eporner.com/api/v2/#terms";
export const EPORNER_API_DOCS_URL = "https://www.eporner.com/api/v2/";

/** True when an Eporner base URL is configured (always true by default). */
export const isEpornerConfigured = Boolean(EPORNER_API_BASE);

export class EpornerError extends Error {
  status: number;
  problem?: EpornerProblem;
  constructor(message: string, status: number, problem?: EpornerProblem) {
    super(message);
    this.name = "EpornerError";
    this.status = status;
    this.problem = problem;
  }
}

type QueryValue = string | number | boolean | undefined | null;

function buildUrl(path: string, params: Record<string, QueryValue>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    search.set(key, String(value));
  }
  const query = search.toString();
  return `${EPORNER_API_BASE.replace(/\/$/, "")}${path}${query ? `?${query}` : ""}`;
}

async function request<T>(path: string, params: Record<string, QueryValue> = {}): Promise<T> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 20_000);
  let response: Response;
  try {
    response = await fetch(buildUrl(path, { format: "json", ...params }), {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") {
      throw new EpornerError("Eporner API request timed out.", 0);
    }
    // Network failure / CORS / offline — surface a human-readable message.
    throw new EpornerError(
      "Could not reach the Eporner API from this browser (offline, blocked, or CORS). Check your connection and try again.",
      0
    );
  } finally {
    clearTimeout(timeout);
  }

  if (!response.ok) {
    let problem: EpornerProblem | undefined;
    try {
      problem = (await response.json()) as EpornerProblem;
    } catch {
      problem = undefined;
    }
    throw new EpornerError(
      problem?.detail ?? `Eporner API error (${response.status}).`,
      response.status,
      problem
    );
  }
  return (await response.json()) as T;
}

// ---------------------------------------------------------------------------
// Video search / single video
// ---------------------------------------------------------------------------

export interface SearchVideosParams {
  /** Search words; every word must match. Defaults to `all` on the API. */
  query?: string;
  per_page?: number;
  page?: number;
  order?: EpornerSearchOrder;
  /** 0 = exclude gay content, 1 = include, 2 = only gay content. */
  gay?: 0 | 1 | 2;
  /** 0 = exclude low quality, 1 = include, 2 = only low quality. */
  lq?: 0 | 1 | 2;
  min_duration?: number;
  max_duration?: number;
  added_after?: string;
  added_before?: string;
  thumbsize?: EpornerThumbSize;
  thumbs?: EpornerThumbs;
  fields?: EpornerVideoFields[];
  lang?: string;
}

/**
 * Every provider listing the site shows comes through here, so this is where
 * wording that suggests a minor or rape is left out. The result is a copy: the
 * provider's own totals and pages stay as reported.
 */
export async function searchVideos(params: SearchVideosParams = {}): Promise<EpornerSearchResult> {
  const { fields, ...rest } = params;
  const result = await request<EpornerSearchResult>("/video/search/", {
    ...rest,
    fields: fields?.length ? fields.join(",") : undefined,
  });
  return {
    ...result,
    videos: (Array.isArray(result.videos) ? result.videos : []).filter((video) => !describesAbuse(video)),
  };
}

export interface GetVideoParams {
  thumbsize?: EpornerThumbSize;
  thumbs?: EpornerThumbs;
  fields?: EpornerVideoFields[];
  lang?: string;
}

/**
 * One video by its 11-character id. The API answers with an empty array
 * when there is no such video — this helper normalises that to `null`.
 */
export async function getVideo(id: string, params: GetVideoParams = {}): Promise<EpornerVideo | null> {
  const { fields, ...rest } = params;
  const data = await request<EpornerVideo | []>(`/video/id/`, {
    id,
    ...rest,
    fields: fields?.length ? fields.join(",") : undefined,
  });
  if (Array.isArray(data) || describesAbuse(data)) return null;
  return data;
}

// ---------------------------------------------------------------------------
// Removed / status
// ---------------------------------------------------------------------------

export function listRemovedVideos(params: {
  since?: string;
  after?: string;
  per_page?: number;
} = {}): Promise<EpornerRemovedList> {
  return request<EpornerRemovedList>("/video/removed/", params);
}

/** Status of 1–100 video ids, in the order asked. */
export function getVideoStatus(ids: string[]): Promise<EpornerStatusList> {
  return request<EpornerStatusList>("/video/status/", { id: ids.join(",") });
}

// ---------------------------------------------------------------------------
// Reference lists
// ---------------------------------------------------------------------------

export function listCategories(): Promise<EpornerCategoryList> {
  return request<EpornerCategoryList>("/categories/");
}

export function listPornstars(params: { page?: number; per_page?: number } = {}): Promise<EpornerPornstarList> {
  return request<EpornerPornstarList>("/pornstars/", params);
}

// ---------------------------------------------------------------------------
// oEmbed
// ---------------------------------------------------------------------------

export function getOembed(
  url: string,
  params: { maxwidth?: number; maxheight?: number } = {}
): Promise<EpornerOembed> {
  return request<EpornerOembed>("/oembed/", { url, ...params });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/** Extract the 11-character video id from a video page / embed URL, if present. */
export function videoIdFromUrl(url: string): string | null {
  const match = url.match(/(?:video-|embed\/)([A-Za-z0-9]{11})/);
  return match?.[1] ?? null;
}

/** The provider's `added` is Central European time without an offset. */
function addedAt(added: string): number {
  const asUtc = Date.parse(`${added.replace(" ", "T")}Z`);
  if (!Number.isFinite(asUtc)) return NaN;
  const local = new Date(asUtc).toLocaleString("sv-SE", { timeZone: "Europe/Berlin" });
  return asUtc - (Date.parse(`${local.replace(" ", "T")}Z`) - asUtc);
}

/** `Just added`, `5h ago`, `3d ago`, then weeks; "" when the date is unknown. */
export function formatAddedAgo(added: string, now = Date.now()): string {
  const hours = (now - addedAt(added)) / 3_600_000;
  if (!Number.isFinite(hours)) return "";
  if (hours < 1) return "Just added";
  if (hours < 24) return `${Math.floor(hours)}h ago`;
  if (hours < 24 * 14) return `${Math.floor(hours / 24)}d ago`;
  return `${Math.floor(hours / (24 * 7))}w ago`;
}

/** `1234567` → `1.2M`, `1234` → `1.2K`. */
export function formatViews(views: number): string {
  if (views >= 1_000_000) return `${(views / 1_000_000).toFixed(1).replace(/\.0$/, "")}M`;
  if (views >= 1_000) return `${(views / 1_000).toFixed(1).replace(/\.0$/, "")}K`;
  return String(views);
}
