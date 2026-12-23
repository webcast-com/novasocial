"use client";

import Link from "next/link";
import { useState } from "react";
import { Clock3, Eye, Heart, Play, Search, Star } from "lucide-react";
import { formatAddedAgo } from "@/lib/eporner/client";
import type { EpornerVideo } from "@/lib/eporner/types";
import { epornerCategoryHref } from "@/lib/eporner/category-catalog";

/** The topic used by the reference card's “More like this” link. */
export function getVideoRelatedTopic(
  video: Pick<EpornerVideo, "categories" | "keywords">,
): string | null {
  const category = video.categories?.find((item) => item.name?.trim())?.name.trim();
  if (category) return category;
  return String(video.keywords || "")
    .split(",")
    .map((keyword) => keyword.trim())
    .find(Boolean) ?? null;
}

/** Match the reference card: group normally, compact only from 10,000 views. */
export function formatVideoCardViews(views: number): string {
  const value = Number(views) || 0;
  return new Intl.NumberFormat("en", {
    notation: value >= 10_000 ? "compact" : "standard",
    maximumFractionDigits: 1,
  }).format(value);
}

interface EpornerVideoCardProps {
  video: EpornerVideo;
  href: string;
  ageConfirmed: boolean;
  saved?: boolean;
  onToggleSave?: (video: EpornerVideo) => void;
  onOpen?: () => void;
  /** In a row of new videos: shows when the video was added instead of its rating, which
   *  a new video rarely has, and leaves out "More like this". */
  inNewRow?: boolean;
}

/**
 * Shared AfterDark-style listing card for external video grids.
 *
 * The image element is not rendered until consent, and a failed image falls
 * back to the same play placeholder as a missing thumbnail.
 */
export default function EpornerVideoCard({
  video,
  href,
  ageConfirmed,
  saved = false,
  onToggleSave,
  onOpen,
  inNewRow = false,
}: EpornerVideoCardProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const thumbnail = video.default_thumb?.src ?? "";
  const showThumbnail = Boolean(ageConfirmed && thumbnail && failedSrc !== thumbnail);
  const relatedCategory = video.categories?.find((item) => item.name?.trim());
  const relatedTopic = getVideoRelatedTopic(video);
  const relatedHref = relatedCategory
    ? epornerCategoryHref(relatedCategory)
    : relatedTopic
      ? `/discover/?q=${encodeURIComponent(relatedTopic)}`
      : null;
  const qualityLabel = video.quality?.hd
    ? Number(video.quality.fps) >= 60
      ? "HD · 60 FPS"
      : "HD"
    : null;

  return (
    <article className="eporner-video-card relative min-w-0">
      <Link
        href={href}
        onClick={() => onOpen?.()}
        aria-label={`Open details for ${video.title}`}
        className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
      >
        <div className="relative isolate aspect-video overflow-hidden rounded-xl bg-slate-900 shadow-[0_5px_20px_rgba(0,0,0,0.12)]">
          {showThumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumbnail}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setFailedSrc(thumbnail)}
              className="eporner-video-card-image absolute inset-0 z-0 h-full w-full object-cover"
            />
          ) : (
            <span
              className="absolute inset-0 z-0 flex items-center justify-center bg-[radial-gradient(circle_at_center,#342a35,#1b1920)] text-slate-400"
              aria-label={ageConfirmed ? "Video preview unavailable" : "Video preview hidden until age confirmation"}
            >
              <Play className="h-7 w-7" aria-hidden="true" />
            </span>
          )}
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 top-[40%] z-[1] bg-gradient-to-b from-transparent to-black/60"
          />
          <span
            aria-hidden="true"
            className="eporner-video-card-play pointer-events-none absolute inset-0 z-[2] flex items-center justify-center bg-black/10"
          >
            <span className="rounded-full bg-black/60 p-3 text-white backdrop-blur-sm">
              <Play className="h-5 w-5 fill-current" />
            </span>
          </span>
          {qualityLabel && (
            <span className="absolute left-2 top-2 z-[3] rounded-md bg-slate-950/80 px-2 py-1 text-[9px] font-extrabold tracking-wide text-white backdrop-blur-sm">
              {qualityLabel}
            </span>
          )}
          <span className="absolute bottom-2 right-2 z-[3] rounded-md bg-black/75 px-2 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
            {video.length_min || "—"}
          </span>
        </div>
        <div className="px-0.5 pb-1 pt-3">
          <h3
            title={video.title}
            className="line-clamp-2 min-h-[2.9em] text-xs font-semibold leading-[1.45] tracking-normal text-slate-100"
          >
            {video.title}
          </h3>
          <div
            className={`mt-1 flex items-center gap-x-3 text-[10px] font-medium text-slate-400 ${
              inNewRow ? "h-4 overflow-hidden whitespace-nowrap" : "flex-wrap gap-y-1"
            }`}
          >
            <span className="inline-flex items-center gap-1.5">
              <Eye className="h-3 w-3 text-slate-500" aria-hidden="true" />
              {formatVideoCardViews(video.views)} views
            </span>
            {inNewRow ? (
              <span className="inline-flex items-center gap-1.5">
                <Clock3 className="h-3 w-3 text-slate-500" aria-hidden="true" />
                {formatAddedAgo(video.added)}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5">
                <Star className="h-3 w-3 text-slate-500" aria-hidden="true" />
                {video.rate ? `${video.rate} / 5` : "Unrated"}
              </span>
            )}
          </div>
        </div>
      </Link>

      {relatedHref && !inNewRow && (
        <Link
          href={relatedHref}
          aria-label={`Find more videos like ${video.title}`}
          className="inline-flex min-h-7 items-center gap-1.5 px-0.5 text-[10px] text-rose-300/80 transition hover:text-rose-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <Search className="h-3 w-3" aria-hidden="true" />
          <span>More like this</span>
        </Link>
      )}

      {onToggleSave && (
        <button
          type="button"
          aria-pressed={saved}
          title={saved ? "Remove from saved" : "Save listing"}
          aria-label={saved ? `Remove ${video.title} from saved listings` : `Save ${video.title}`}
          onClick={() => onToggleSave(video)}
          className={`eporner-video-card-save absolute right-2 top-2 z-20 grid h-8 w-8 place-items-center rounded-full bg-slate-950/80 text-slate-100 shadow-lg backdrop-blur transition hover:bg-indigo-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 ${saved ? "is-saved text-rose-300" : ""}`}
        >
          <Heart className="h-4 w-4" fill={saved ? "currentColor" : "none"} aria-hidden="true" />
        </button>
      )}
    </article>
  );
}
