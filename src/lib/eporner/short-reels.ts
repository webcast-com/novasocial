import { splitVideoKeywords } from "./reel-keywords";
import type { EpornerThumbnail, EpornerVideo } from "./types";

/** Short-form cutoff for the reels player: catalog clips at or below five minutes. */
export const SHORT_REEL_MAX_SECONDS = 300;

/** Clips the build snapshot hands to the reels feed before the API pages in more. */
export const SHORT_REEL_FEED_LIMIT = 180;

/** Browser paging of the provider search: the API accepts 1–1000 per page. */
export const SHORT_REEL_PAGE_SIZE = 100;

/** Hard ceiling on rendered clips so one feed cannot grow without bound. */
export const SHORT_REEL_MAX_CLIPS = 600;

/** A category offered by the reels rail (provider list or discovered in results). */
export interface ReelCategoryOption {
  name: string;
  slug: string;
}

/** Slim, serialisable projection of a catalog listing for the reels player. */
export interface ShortReel {
  id: string;
  title: string;
  url: string;
  embed: string;
  added: string;
  length_min: string;
  length_sec: number;
  views: number;
  rate: string;
  default_thumb?: EpornerThumbnail;
  categories: Array<{ name: string; slug: string }>;
  /** Provider keyword tags (short, de-duplicated) shown as hashtags. */
  keywords: string[];
}

/** Ask the embedded player to start playback as soon as it loads. */
export function withAutoplayParam(embed: string): string {
  if (!embed) return embed;
  return `${embed}${embed.includes("?") ? "&" : "?"}autoplay=1`;
}

/** Concatenate reel lists, keeping the first occurrence of each clip. */
export function mergeReelLists(...lists: ReadonlyArray<ReadonlyArray<ShortReel>>): ShortReel[] {
  const seen = new Set<string>();
  const output: ShortReel[] = [];
  for (const list of lists) {
    for (const reel of list) {
      if (!reel?.id || seen.has(reel.id)) continue;
      seen.add(reel.id);
      output.push(reel);
    }
  }
  return output;
}

/**
 * Choose the clip the auto-player should mount: the most visible reel above
 * `minRatio`, skipping one the viewer stopped manually. Returns null when no
 * reel is sufficiently in view.
 */
export function pickActiveReel(
  ratios: ReadonlyMap<string, number>,
  pausedId: string | null,
  minRatio = 0.6,
): string | null {
  let bestId: string | null = null;
  let bestRatio = minRatio;
  for (const [id, ratio] of ratios) {
    if (id === pausedId || ratio < minRatio) continue;
    if (bestId === null || ratio > bestRatio) {
      bestId = id;
      bestRatio = ratio;
    }
  }
  return bestId;
}

/** Project a validated catalog listing into the reels payload. */
export function toShortReel(video: EpornerVideo): ShortReel {
  return {
    id: video.id,
    title: video.title,
    url: video.url,
    embed: video.embed,
    added: video.added,
    length_min: video.length_min,
    length_sec: video.length_sec,
    views: video.views,
    rate: video.rate,
    ...(video.default_thumb ? { default_thumb: video.default_thumb } : {}),
    categories: (video.categories ?? []).map((category) => ({ name: category.name, slug: category.slug })).slice(0, 2),
    keywords: splitVideoKeywords(video.keywords ?? "", 4),
  };
}
