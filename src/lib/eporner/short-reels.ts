import type { EpornerThumbnail, EpornerVideo } from "./types";

/** Short-form cutoff for the reels player: catalog clips at or below five minutes. */
export const SHORT_REEL_MAX_SECONDS = 300;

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
}

/** Ask the embedded player to start playback as soon as it loads. */
export function withAutoplayParam(embed: string): string {
  if (!embed) return embed;
  return `${embed}${embed.includes("?") ? "&" : "?"}autoplay=1`;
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
  };
}
