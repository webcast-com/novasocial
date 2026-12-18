/**
 * Eporner API v2 — TypeScript types.
 *
 * Mirrors the schemas in `scripts/eporner-api-v2.openapi.json`
 * (OpenAPI 3.1, Eporner API 2.1.0, server: https://www.eporner.com/api/v2).
 * Every type below maps 1:1 to a `#/components/schemas/*` entry in that
 * spec, so if the spec is regenerated the types can be diffed against it.
 */

export interface EpornerThumbnail {
  size: "small" | "medium" | "big";
  width: number;
  height: number;
  src: string;
}

export interface EpornerCategory {
  id: number;
  name: string;
  slug: string;
  url: string;
}

export interface EpornerPornstarRef {
  id: number;
  name: string;
  url: string;
}

export interface EpornerPornstar {
  id: number;
  name: string;
  url: string;
  gender: "female" | "male";
  videos: number;
  photos: number;
}

export type EpornerQualityLevel =
  | "240p"
  | "360p"
  | "480p"
  | "720p"
  | "1080p"
  | "1440p"
  | "2160p";

export interface EpornerQuality {
  max: string | null;
  available: EpornerQualityLevel[];
  hd: boolean;
  fps: number;
  vr: boolean;
}

export interface EpornerTranslation {
  lang: string;
  title: string;
}

export interface EpornerVideo {
  id: string;
  title: string;
  keywords: string;
  views: number;
  /** Rating "0.00"–"5.00" as a string with two decimals. */
  rate: string;
  url: string;
  /** `YYYY-MM-DD hh:mm:ss` Central European time, no offset. */
  added: string;
  length_sec: number;
  /** Length as `m:ss` (minutes are not folded into hours). */
  length_min: string;
  /** Player address — use as the `src` of an iframe. */
  embed: string;
  default_thumb?: EpornerThumbnail;
  thumbs?: EpornerThumbnail[];
  /** Only present when `fields=categories` was requested. */
  categories?: EpornerCategory[];
  /** Only present when `fields=pornstars` was requested. */
  pornstars?: EpornerPornstarRef[];
  /** Only present when `fields=quality` was requested. */
  quality?: EpornerQuality;
  /** Only present when `lang` was requested; `null` where no translation exists. */
  translation?: EpornerTranslation | null;
}

export interface EpornerSearchResult {
  count: number;
  start: number;
  per_page: number;
  page: number;
  time_ms: number;
  total_count: number;
  total_pages: number;
  videos: EpornerVideo[];
}

export interface EpornerRemovedEntry {
  id: string;
  removed_at: string;
}

export interface EpornerRemovedList {
  since: string;
  count: number;
  has_more: boolean;
  next?: string;
  removed: EpornerRemovedEntry[];
}

export type EpornerVideoStatus = "active" | "removed" | "unavailable" | "unknown";

export interface EpornerStatusEntry {
  id: string;
  status: EpornerVideoStatus;
  removed_at?: string;
}

export interface EpornerStatusList {
  count: number;
  videos: EpornerStatusEntry[];
}

export interface EpornerCategoryList {
  count: number;
  categories: EpornerCategory[];
}

export interface EpornerPornstarList {
  count: number;
  page: number;
  per_page: number;
  total_count: number;
  total_pages: number;
  pornstars: EpornerPornstar[];
}

export interface EpornerOembed {
  version: "1.0";
  type: "video";
  provider_name: string;
  provider_url: string;
  title: string;
  /** Markup to place on the page: an iframe with the player. */
  html: string;
  width: number;
  height: number;
  thumbnail_url?: string;
  thumbnail_width?: number;
  thumbnail_height?: number;
}

/** RFC 9457 problem document returned on errors. */
export interface EpornerProblem {
  type: string;
  title: string;
  status: number;
  detail: string;
  parameter?: string;
}

export type EpornerSearchOrder =
  | "latest"
  | "longest"
  | "shortest"
  | "top-rated"
  | "most-popular"
  | "top-weekly"
  | "top-monthly";

export type EpornerThumbSize = "small" | "medium" | "big";
export type EpornerThumbs = "all" | "default" | "none";
export type EpornerVideoFields = "categories" | "pornstars" | "quality";
