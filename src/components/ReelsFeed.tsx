"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowUpRight,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Clock3,
  ExternalLink,
  Eye,
  Film,
  Flame,
  Info,
  LayoutList,
  Loader2,
  Play,
  Search,
  Share2,
  ShieldAlert,
  Sparkles,
  Star,
  X,
} from "lucide-react";
import { useAgeConfirmation } from "@/components/discover/AgeGatedMedia";
import { formatVideoCardViews } from "@/components/EpornerVideoCard";
import { AGE_CONFIRM_EVENT, AGE_KEY } from "@/lib/eporner/constants";
import { searchVideos } from "@/lib/eporner/client";
import { normalizeLiveVideos } from "@/lib/eporner/live-catalog";
import { getSavedVideos, toggleSavedVideo, type SavedEpornerVideo } from "@/lib/eporner/saved-videos";
import {
  mergeReelLists,
  pickActiveReel,
  SHORT_REEL_MAX_CLIPS,
  SHORT_REEL_MAX_SECONDS,
  SHORT_REEL_PAGE_SIZE,
  toShortReel,
  withAutoplayParam,
  type ReelCategoryOption,
  type ShortReel,
} from "@/lib/eporner/short-reels";
import { collectReelKeywords, keywordSearchHref, type ReelKeyword } from "@/lib/eporner/reel-keywords";
import { externalCategoryPath, externalVideoPath, sortPath } from "@/lib/eporner/static-routes";
import { siteUrlForPath } from "@/lib/seo/jsonld";

interface Props {
  shortVideos: ShortReel[];
  /** The provider's category list (built at build time) for the left rail. */
  catalogCategories?: ReelCategoryOption[];
  /** Ranked keywords carried by the snapshot clips, for the keyword cloud. */
  keywords?: ReelKeyword[];
  onShowToast: (message: string, points?: number, error?: boolean) => void;
}

/** One provider page-set per category key ("all" or a category slug). */
interface RemoteFeed {
  reels: ShortReel[];
  page: number;
  totalPages: number;
  status: "loading" | "ready" | "error";
  error: string | null;
}

type FeedTab = "foryou" | "trending" | "newest" | "saved";

const TABS: ReadonlyArray<{ id: FeedTab; label: string; Icon: React.ComponentType<{ className?: string }> }> = [
  { id: "foryou", label: "For You", Icon: Sparkles },
  { id: "trending", label: "Trending", Icon: Flame },
  { id: "newest", label: "Newest", Icon: Clock3 },
  { id: "saved", label: "Saved", Icon: Bookmark },
];

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function confirmAge() {
  try {
    window.localStorage.setItem(AGE_KEY, "1");
  } catch {
    // Consent still applies for this view when storage is unavailable.
  }
  window.dispatchEvent(new CustomEvent(AGE_CONFIRM_EVENT, { detail: { confirmed: true } }));
}

function formatDuration(reel: ShortReel): string {
  if (reel.length_min) return reel.length_min;
  const total = Math.max(0, Math.floor(reel.length_sec));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

/** Deterministic `14 Dec 2026` label — safe to render during SSR (no clock). */
function formatAdded(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value ?? "");
  if (!match) return "";
  const month = MONTHS[Number(match[2]) - 1];
  return month ? `${Number(match[3])} ${month} ${match[1]}` : "";
}

function formatRating(value: string): string {
  const rating = Number(value);
  return Number.isFinite(rating) && rating > 0 ? rating.toFixed(1) : "";
}

/** `m:ss` as published by the catalog → seconds, for the saved-list fallback. */
function lengthSecFromLabel(label: string): number {
  const parts = label.split(":").map((part) => Number(part));
  if (!parts.length || parts.some((part) => !Number.isFinite(part))) return 0;
  return parts.reduce((total, part) => total * 60 + Math.max(0, Math.floor(part)), 0);
}

function savedToReel(video: SavedEpornerVideo): ShortReel {
  return {
    id: video.id,
    title: video.title,
    url: video.url,
    embed: video.embed,
    added: video.added,
    length_min: video.length_min,
    length_sec: lengthSecFromLabel(video.length_min),
    views: video.views,
    rate: video.rate,
    ...(video.default_thumb ? { default_thumb: video.default_thumb } : {}),
    categories: [],
    keywords: [],
  };
}

/**
 * "For You" spreads the catalogue across categories (round-robin, most watched
 * first inside each bucket) so consecutive clips are not all from one tag.
 */
function mixForYou(reels: ShortReel[]): ShortReel[] {
  const buckets = new Map<string, ShortReel[]>();
  for (const reel of reels) {
    const key = reel.categories[0]?.slug ?? "other";
    const bucket = buckets.get(key);
    if (bucket) bucket.push(reel);
    else buckets.set(key, [reel]);
  }
  const queues = [...buckets.values()];
  if (!queues.length) return [];
  const output: ShortReel[] = [];
  for (let index = 0; output.length < reels.length; index += 1) {
    const next = queues[index % queues.length].shift();
    if (next) output.push(next);
  }
  return output;
}

/* ---------------------------------------------------------------- slide ---- */

interface SlideProps {
  reel: ShortReel;
  index: number;
  total: number;
  isActive: boolean;
  isSaved: boolean;
  ageConfirmed: boolean;
  failedThumbs: readonly string[];
  onPlay: (reel: ShortReel) => void;
  onStop: (id: string) => void;
  onSave: (reel: ShortReel) => void;
  onShare: (reel: ShortReel) => void;
  onThumbError: (src: string) => void;
}

function RailButton({
  label,
  onClick,
  children,
  active = false,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
  active?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={active || undefined}
      className="group flex w-14 flex-col items-center gap-1 text-white focus:outline-none"
    >
      <span
        className={`grid h-11 w-11 place-items-center rounded-full border backdrop-blur-md transition group-hover:scale-105 group-focus-visible:ring-2 group-focus-visible:ring-fuchsia-400/70 ${
          active
            ? "border-amber-300/60 bg-amber-400/20 text-amber-300"
            : "border-white/15 bg-black/55 text-white group-hover:bg-black/75"
        }`}
      >
        {children}
      </span>
      <span className="text-[10px] font-bold uppercase tracking-wide text-white/70 drop-shadow">{label}</span>
    </button>
  );
}

function ReelSlideComponent({
  reel,
  index,
  total,
  isActive,
  isSaved,
  ageConfirmed,
  failedThumbs,
  onPlay,
  onStop,
  onSave,
  onShare,
  onThumbError,
}: SlideProps) {
  const thumbnail = reel.default_thumb?.src ?? "";
  const showThumbnail = Boolean(ageConfirmed && thumbnail && !failedThumbs.includes(thumbnail));
  const categories = reel.categories.filter((category) => category.name.trim());
  const rating = formatRating(reel.rate);
  const added = formatAdded(reel.added);

  return (
    <article
      data-reel-id={reel.id}
      aria-roledescription="slide"
      aria-label={`${index + 1} of ${total}`}
      className="relative h-full w-full shrink-0 snap-start snap-always overflow-hidden bg-black"
    >
      {isActive ? (
        <div className="absolute inset-0 flex items-center justify-center bg-black">
          {showThumbnail && (
            // Blurred poster fills the portrait frame around the 16:9 player.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumbnail}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full scale-110 object-cover opacity-40 blur-2xl"
            />
          )}
          <div aria-hidden="true" className="absolute inset-0 bg-black/60" />
          <iframe
            src={withAutoplayParam(reel.embed)}
            title={`${reel.title} player`}
            className="relative aspect-video w-full border-0 bg-black"
            allow="fullscreen; autoplay; encrypted-media; picture-in-picture"
            allowFullScreen
            referrerPolicy="strict-origin-when-cross-origin"
          />
          <button
            type="button"
            onClick={() => onStop(reel.id)}
            aria-label="Stop playback"
            className="absolute right-3 top-3 z-30 grid h-9 w-9 place-items-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur transition hover:bg-black/85"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <>
          {showThumbnail ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumbnail}
              alt=""
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => onThumbError(thumbnail)}
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : (
            <span
              aria-hidden="true"
              className="absolute inset-0 bg-[radial-gradient(circle_at_50%_35%,#3a2136,#111018_58%,#08070c)]"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-black via-black/25 to-black/45"
          />
          {!showThumbnail && (
            <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-slate-500">
              <Film className="h-9 w-9" />
              <span className="text-[10px] font-bold uppercase tracking-wider">
                {ageConfirmed ? "Preview unavailable" : "Preview hidden until 18+ confirmed"}
              </span>
            </span>
          )}
          <button
            type="button"
            onClick={() => onPlay(reel)}
            aria-label={`Play ${reel.title}`}
            className="group absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/5 transition hover:bg-black/25"
          >
            <span className="grid h-16 w-16 place-items-center rounded-full border border-white/30 bg-white/15 text-white shadow-2xl backdrop-blur-md transition group-hover:scale-105 group-hover:bg-white/25">
              <Play className="ml-0.5 h-7 w-7 fill-current" />
            </span>
            <span className="rounded-full bg-black/55 px-3 py-1 text-[10px] font-black uppercase tracking-wider text-white/80 backdrop-blur">
              Tap to play
            </span>
          </button>
        </>
      )}

      {/* Top scrim keeps counters legible over bright posters. */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 z-10 h-24 bg-gradient-to-b from-black/75 via-black/25 to-transparent"
      />

      <div className="pointer-events-none absolute left-3 top-3 z-20 flex flex-wrap items-center gap-1.5">
        <span className="rounded-md bg-black/60 px-2 py-1 text-[10px] font-black tabular-nums text-white backdrop-blur">
          {index + 1} / {total}
        </span>
        <span className="inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-[10px] font-bold text-white backdrop-blur">
          <Clock3 className="h-3 w-3" aria-hidden="true" />
          {formatDuration(reel)}
        </span>
        {isActive && (
          <span className="inline-flex items-center gap-1.5 rounded-md bg-fuchsia-600/90 px-2 py-1 text-[10px] font-black uppercase tracking-wider text-white shadow-lg shadow-fuchsia-900/40">
            <span className="reel-equalizer text-white" aria-hidden="true">
              <span />
              <span />
              <span />
            </span>
            Playing
          </span>
        )}
      </div>

      {/* Caption block */}
      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black via-black/70 to-transparent px-4 pb-[max(1.15rem,env(safe-area-inset-bottom))] pt-24">
        <div className="pr-16 sm:pr-20">
          {(categories.length > 0 || reel.keywords.length > 0) && (
            <div className="pointer-events-auto mb-1.5 flex flex-wrap items-center gap-1.5">
              {categories.map((category) => {
                const href = category.slug ? externalCategoryPath(category.slug) : "";
                const chipClass =
                  "rounded-full border border-fuchsia-300/25 bg-fuchsia-500/15 px-2 py-0.5 text-[10px] font-bold text-white/90 backdrop-blur-sm transition hover:border-fuchsia-300/70 hover:bg-fuchsia-500/25 hover:text-white";
                return href ? (
                  <Link key={category.slug} href={href} className={chipClass}>
                    #{category.name}
                  </Link>
                ) : (
                  <span key={category.name} className={chipClass}>
                    #{category.name}
                  </span>
                );
              })}
              {reel.keywords.slice(0, 3).map((keyword) => (
                <Link
                  key={keyword}
                  href={keywordSearchHref(keyword)}
                  className="rounded-full border border-white/15 bg-black/45 px-2 py-0.5 text-[10px] font-semibold text-white/75 backdrop-blur-sm transition hover:border-fuchsia-300/70 hover:text-white"
                >
                  #{keyword}
                </Link>
              ))}
            </div>
          )}
          <h2 className="line-clamp-2 text-[15px] font-bold leading-snug text-white [text-shadow:0_1px_14px_rgba(0,0,0,0.65)]">
            {reel.title}
          </h2>
          <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-white/70">
            <span className="inline-flex items-center gap-1">
              <Eye className="h-3.5 w-3.5" aria-hidden="true" />
              {formatVideoCardViews(reel.views)} views
            </span>
            {rating && (
              <span className="inline-flex items-center gap-1 text-amber-200/90">
                <Star className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                {rating}
              </span>
            )}
            {added && <span>{added}</span>}
            <span className="rounded border border-white/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-white/45">
              External catalog
            </span>
          </div>
        </div>
      </div>

      {/* Action rail */}
      <div className="absolute bottom-24 right-2.5 z-20 flex flex-col items-center gap-2.5 sm:bottom-28 sm:right-3">
        <RailButton
          label={isSaved ? "Saved" : "Save"}
          active={isSaved}
          onClick={() => onSave(reel)}
        >
          <Bookmark className={`h-5 w-5 ${isSaved ? "fill-current" : ""}`} aria-hidden="true" />
        </RailButton>
        <RailButton label="Share" onClick={() => void onShare(reel)}>
          <Share2 className="h-5 w-5" aria-hidden="true" />
        </RailButton>
        <Link
          href={externalVideoPath(reel.id)}
          aria-label={`Open the full listing for ${reel.title}`}
          className="group flex w-14 flex-col items-center gap-1 text-white"
        >
          <span className="grid h-11 w-11 place-items-center rounded-full border border-white/15 bg-black/55 backdrop-blur-md transition group-hover:scale-105 group-hover:bg-black/75">
            <ExternalLink className="h-5 w-5" aria-hidden="true" />
          </span>
          <span className="text-[10px] font-bold uppercase tracking-wide text-white/70 drop-shadow">Details</span>
        </Link>
      </div>
    </article>
  );
}

/** Memoised: only the clips whose state changed re-render as the feed grows. */
const ReelSlide = React.memo(ReelSlideComponent);

/* ------------------------------------------------------- category rail ---- */

interface CategoryItem {
  name: string;
  slug: string;
  count: number;
}

function CategoryRail({
  total,
  allCount,
  activeSlug,
  groups,
  isLoading,
  search,
  onSearch,
  onSelect,
  onClose,
  keywordHref,
  className = "",
}: {
  total: number;
  allCount: number;
  activeSlug: string;
  groups: { withClips: CategoryItem[]; rest: CategoryItem[]; searching: boolean };
  isLoading: (slug: string) => boolean;
  search: string;
  onSearch: (value: string) => void;
  onSelect: (slug: string) => void;
  onClose?: () => void;
  /** Anchor to the keyword cloud; omitted while there are no keywords. */
  keywordHref?: string;
  className?: string;
}) {
  const allActive = activeSlug === "all";
  const row = (item: CategoryItem) => (
    <button
      key={item.slug}
      type="button"
      aria-pressed={activeSlug === item.slug}
      onClick={() => onSelect(item.slug)}
      className={`group flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition ${
        activeSlug === item.slug
          ? "bg-gradient-to-r from-fuchsia-600/90 to-indigo-600/80 text-white shadow-lg shadow-fuchsia-950/40"
          : "text-white/65 hover:bg-white/[0.07] hover:text-white"
      }`}
    >
      <span
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[11px] font-black ${
          activeSlug === item.slug ? "bg-white/20 text-white" : "bg-white/[0.08] text-white/60 group-hover:text-white"
        }`}
        aria-hidden="true"
      >
        {item.name.slice(0, 1).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1 truncate text-[12px] font-bold">#{item.name}</span>
      {isLoading(item.slug) ? (
        <Loader2 role="img" aria-label="Loading clips" className="h-3.5 w-3.5 shrink-0 animate-spin text-fuchsia-300" />
      ) : item.count > 0 ? (
        <span
          className={`rounded-full px-1.5 text-[10px] font-black tabular-nums ${
            activeSlug === item.slug ? "bg-black/25 text-white" : "bg-white/10 text-white/45"
          }`}
        >
          {item.count}
        </span>
      ) : null}
    </button>
  );

  return (
    <nav aria-label="Categories" className={`flex min-h-0 flex-col ${className}`}>
      <div className="flex items-start justify-between gap-2 pb-2">
        <div>
          <h2 className="text-[11px] font-black uppercase tracking-[0.16em] text-white/45">Categories</h2>
          <p className="text-[10px] font-semibold text-white/25">
            {total} tags · {allCount} clips
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close categories"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/10 bg-white/5 text-white/70 transition hover:bg-white/15"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="relative mb-1.5">
        <Search
          className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/30"
          aria-hidden="true"
        />
        <input
          type="search"
          value={search}
          onChange={(event) => onSearch(event.target.value)}
          placeholder="Find a category"
          aria-label="Find a category"
          className="w-full rounded-xl border border-white/10 bg-white/[0.06] py-1.5 pl-7 pr-2 text-[11px] font-bold text-white placeholder:text-white/25 focus:border-fuchsia-400/50 focus:outline-none"
        />
      </div>

      <div className="custom-scrollbar min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
        <button
          type="button"
          aria-pressed={allActive}
          onClick={() => onSelect("all")}
          className={`group flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition ${
            allActive
              ? "bg-gradient-to-r from-fuchsia-600/90 to-indigo-600/80 text-white shadow-lg shadow-fuchsia-950/40"
              : "text-white/65 hover:bg-white/[0.07] hover:text-white"
          }`}
        >
          <span
            className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg ${
              allActive ? "bg-white/20 text-white" : "bg-white/[0.08] text-white/60 group-hover:text-white"
            }`}
            aria-hidden="true"
          >
            <Sparkles className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0 flex-1 truncate text-[12px] font-bold">All reels</span>
          <span
            className={`rounded-full px-1.5 text-[10px] font-black tabular-nums ${
              allActive ? "bg-black/25 text-white" : "bg-white/10 text-white/45"
            }`}
          >
            {allCount}
          </span>
        </button>

        {groups.searching ? (
          groups.withClips.length + groups.rest.length > 0 ? (
            [...groups.withClips, ...groups.rest].map(row)
          ) : (
            <p className="px-2 py-3 text-[11px] font-semibold leading-relaxed text-white/35">
              No category matches “{search.trim()}”.
            </p>
          )
        ) : (
          <>
            {groups.withClips.length > 0 && (
              <p className="px-2 pb-1 pt-1.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/30">
                In this feed
              </p>
            )}
            {groups.withClips.map(row)}
            <p className="px-2 pb-1 pt-2.5 text-[9px] font-black uppercase tracking-[0.18em] text-white/30">
              All categories
            </p>
            {groups.rest.map(row)}
            {groups.rest.length === 0 && (
              <p className="px-2 py-2 text-[10px] font-semibold text-white/30">
                Every category already has clips in this feed.
              </p>
            )}
          </>
        )}
      </div>

      <div className="mt-2 space-y-1.5">
        {keywordHref && (
          <a
            href={keywordHref}
            className="inline-flex w-full items-center justify-between gap-2 rounded-xl border border-fuchsia-400/25 bg-fuchsia-500/10 px-2.5 py-2 text-[10px] font-black uppercase tracking-wider text-fuchsia-100 transition hover:border-fuchsia-300/60 hover:bg-fuchsia-500/20"
          >
            All keywords <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
          </a>
        )}
        <Link
          href="/discover/external/category/"
          className="inline-flex w-full items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-2.5 py-2 text-[10px] font-black uppercase tracking-wider text-white/45 transition hover:border-fuchsia-400/40 hover:text-white"
        >
          Category pages <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
      </div>
    </nav>
  );
}

/* -------------------------------------------------------------- age gate --- */

function AgeGate({ onConfirm, browseHref }: { onConfirm: () => void; browseHref: string }) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="reels-age-gate-title"
      className="absolute inset-0 z-50 flex items-center justify-center bg-slate-950/80 px-5 backdrop-blur-md"
    >
      <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-slate-900/85 p-6 text-center shadow-2xl shadow-black/60">
        <span className="mx-auto grid h-14 w-14 place-items-center rounded-2xl bg-gradient-to-tr from-rose-600 via-fuchsia-600 to-indigo-600 text-white shadow-lg shadow-fuchsia-900/40">
          <ShieldAlert className="h-7 w-7" aria-hidden="true" />
        </span>
        <h2 id="reels-age-gate-title" className="mt-4 text-xl font-black text-white">VibeReels is 18+</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          Short clips of five minutes or less from the validated third-party catalog. Confirm your age to unlock
          previews and playback — clips then autoplay as you scroll.
        </p>
        <button
          type="button"
          onClick={onConfirm}
          className="mt-5 w-full rounded-2xl bg-gradient-to-r from-fuchsia-600 to-indigo-600 px-4 py-3 text-sm font-black text-white shadow-lg shadow-fuchsia-900/30 transition hover:from-fuchsia-500 hover:to-indigo-500"
        >
          I am 18+ — start watching
        </button>
        <Link
          href={browseHref}
          className="mt-3 inline-flex items-center gap-1.5 text-xs font-bold text-slate-400 transition hover:text-white"
        >
          Browse all videos instead <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
        <p className="mt-4 text-[11px] leading-relaxed text-slate-500">
          Titles and saved clips stay available without confirmation; previews and players do not load.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ feed --- */

/**
 * TikTok-style vertical reel player: a full-bleed stage under the navbar with
 * a snapping 9:16 feed, tabs, an action rail, keyboard/scroll navigation and an
 * "Up next" queue on desktop. The build-time snapshot (up to 180 clips) is
 * served first, then the provider API is paged in — 100 clips at a time, for the
 * whole catalogue or for the selected category — as the viewer reaches the end
 * of the feed. Previews and players stay behind the age confirmation; only one
 * clip plays at a time and nothing loads before consent.
 */
export default function ReelsFeed({ shortVideos, catalogCategories = [], keywords = [], onShowToast }: Props) {
  const [ageConfirmed] = useAgeConfirmation();
  const [tab, setTab] = useState<FeedTab>("foryou");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [category, setCategory] = useState<string>("all");
  const [saved, setSaved] = useState<SavedEpornerVideo[]>([]);
  const [failedThumbs, setFailedThumbs] = useState<string[]>([]);
  const feedRef = useRef<HTMLDivElement>(null);
  const activeIdRef = useRef<string | null>(null);
  const pausedIdRef = useRef<string | null>(null);
  const [remote, setRemote] = useState<Record<string, RemoteFeed>>({});
  const [categorySearch, setCategorySearch] = useState("");
  const [showCategorySheet, setShowCategorySheet] = useState(false);
  const inflightRef = useRef<Set<string>>(new Set());
  const endRef = useRef<HTMLDivElement>(null);

  const remoteEntry = remote[category];
  const remoteLoading = remoteEntry?.status === "loading";

  /** Snapshot clips for the active tag; API pages are merged on top. */
  const localReels = useMemo(
    () =>
      category === "all"
        ? shortVideos
        : shortVideos.filter((reel) => reel.categories.some((item) => item.slug === category)),
    [shortVideos, category],
  );

  const scopedReels = useMemo(
    () => mergeReelLists(localReels, remoteEntry?.reels ?? []).slice(0, SHORT_REEL_MAX_CLIPS),
    [localReels, remoteEntry],
  );

  const savedReels = useMemo(() => saved.map(savedToReel), [saved]);
  const savedIds = useMemo(() => saved.map((video) => video.id), [saved]);

  /** Everything loaded for the unfiltered feed: snapshot plus paged API results. */
  const allClips = useMemo(
    () => mergeReelLists(shortVideos, remote.all?.reels ?? []),
    [shortVideos, remote],
  );

  /** Server keyword cloud for the build snapshot; rebuilt in the browser when a
   *  feed is served purely from the live API. */
  const keywordCloud = useMemo(
    () => (keywords.length > 0 ? keywords : collectReelKeywords(allClips, catalogCategories, 72)),
    [keywords, allClips, catalogCategories],
  );

  /** Every clip this session has seen, across the feed and every tag fetched. */
  const knownClips = useMemo(
    () => mergeReelLists(shortVideos, ...Object.values(remote).map((entry) => entry.reels)),
    [shortVideos, remote],
  );

  /** Every tag the rail can offer: the provider list plus anything seen in results.
   *  `count` is how many clips of that tag the feed currently holds. */
  const categories = useMemo(() => {
    const counts = new Map<string, { name: string; slug: string; count: number }>();
    for (const option of catalogCategories) {
      if (!option.slug || counts.has(option.slug)) continue;
      counts.set(option.slug, { name: option.name, slug: option.slug, count: 0 });
    }
    for (const reel of knownClips) {
      for (const item of reel.categories) {
        if (!item.slug || !item.name.trim()) continue;
        const entry = counts.get(item.slug);
        if (entry) entry.count += 1;
        else counts.set(item.slug, { name: item.name, slug: item.slug, count: 1 });
      }
    }
    // A tag paged in on demand knows its own size even when results carry no tags.
    for (const [slug, entry] of Object.entries(remote)) {
      if (slug === "all") continue;
      const option = counts.get(slug);
      if (option && entry.reels.length > option.count) option.count = entry.reels.length;
    }
    return [...counts.values()];
  }, [catalogCategories, knownClips, remote]);

  const categoryNames = useMemo(() => {
    const names = new Map<string, string>();
    for (const option of catalogCategories) names.set(option.slug, option.name);
    for (const item of categories) names.set(item.slug, item.name);
    return names;
  }, [catalogCategories, categories]);

  const reels = useMemo(() => {
    if (tab === "trending") return [...scopedReels].sort((a, b) => b.views - a.views);
    if (tab === "newest") return [...scopedReels].sort((a, b) => b.added.localeCompare(a.added));
    if (tab === "saved") return savedReels;
    return mixForYou(scopedReels);
  }, [tab, scopedReels, savedReels]);

  const hasMore =
    tab !== "saved" &&
    scopedReels.length < SHORT_REEL_MAX_CLIPS &&
    (!remoteEntry ||
      remoteEntry.status === "error" ||
      remoteEntry.page < remoteEntry.totalPages);

  const categoryGroups = useMemo(() => {
    const term = categorySearch.trim().toLowerCase();
    const matches = (item: { name: string; slug: string }) =>
      !term || item.name.toLowerCase().includes(term) || item.slug.includes(term);
    const visible = categories.filter(matches);
    return {
      withClips: visible
        .filter((item) => item.count > 0)
        .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      rest: visible.filter((item) => item.count === 0).sort((a, b) => a.name.localeCompare(b.name)),
      searching: Boolean(term),
    };
  }, [categories, categorySearch]);

  /** Chips for phones: tags with clips, plus the active tag when it is empty. */
  const mobileCategories = useMemo(() => {
    const items = [...categoryGroups.withClips];
    if (category !== "all" && !items.some((item) => item.slug === category)) {
      const active = categories.find((item) => item.slug === category);
      if (active) items.push(active);
    }
    return items;
  }, [categoryGroups, category, categories]);

  const activeIndex = activeId ? reels.findIndex((reel) => reel.id === activeId) : -1;
  const activeReel = activeIndex >= 0 ? reels[activeIndex] : null;
  const progress = reels.length ? ((activeIndex >= 0 ? activeIndex + 1 : 0) / reels.length) * 100 : 0;
  const browseAllHref = sortPath("latest");

  const backdropSrc =
    ageConfirmed &&
    activeReel?.default_thumb?.src &&
    !failedThumbs.includes(activeReel.default_thumb.src)
      ? activeReel.default_thumb.src
      : "";

  useEffect(() => {
    try {
      setSaved(getSavedVideos());
    } catch {
      setSaved([]);
    }
  }, []);

  /** Fetch one provider page for a feed key ("all" or a category slug). */
  const loadPage = useCallback(async (key: string, page: number, query: string) => {
    const requestKey = `${key}:${page}`;
    if (inflightRef.current.has(requestKey)) return;
    inflightRef.current.add(requestKey);
    setRemote((prev) => ({
      ...prev,
      [key]: {
        reels: prev[key]?.reels ?? [],
        page: prev[key]?.page ?? 0,
        totalPages: prev[key]?.totalPages ?? 0,
        status: "loading",
        error: null,
      },
    }));
    try {
      const result = await searchVideos({
        query,
        page,
        per_page: SHORT_REEL_PAGE_SIZE,
        order: "most-popular",
        max_duration: SHORT_REEL_MAX_SECONDS,
        thumbsize: "medium",
        thumbs: "default",
        fields: ["categories"],
      });
      const incoming = normalizeLiveVideos(result.videos)
        .filter((video) => video.length_sec > 0 && video.length_sec <= SHORT_REEL_MAX_SECONDS)
        .map(toShortReel);
      setRemote((prev) => {
        const current = prev[key];
        return {
          ...prev,
          [key]: {
            reels: mergeReelLists(current?.reels ?? [], incoming).slice(0, SHORT_REEL_MAX_CLIPS),
            page: Math.max(current?.page ?? 0, page),
            totalPages: Math.max(1, Math.floor(Number(result.total_pages) || page)),
            status: "ready",
            error: null,
          },
        };
      });
    } catch (cause) {
      setRemote((prev) => ({
        ...prev,
        [key]: {
          reels: prev[key]?.reels ?? [],
          page: prev[key]?.page ?? 0,
          totalPages: prev[key]?.totalPages ?? 0,
          status: "error",
          error: cause instanceof Error ? cause.message : "The live catalogue could not be loaded.",
        },
      }));
    } finally {
      inflightRef.current.delete(requestKey);
    }
  }, []);

  const categoryQuery = useCallback(
    (slug: string) => (slug === "all" ? "all" : categoryNames.get(slug) ?? slug.replace(/-/g, " ")),
    [categoryNames],
  );

  /** First page for a tag the snapshot cannot fill (empty build, new category). */
  useEffect(() => {
    if (tab === "saved") return;
    if (remoteEntry) return;
    if (localReels.length > 0) return;
    void loadPage(category, 1, categoryQuery(category));
  }, [tab, category, remoteEntry, localReels.length, loadPage, categoryQuery]);

  /** Next provider page for the active feed (called by the end card). */
  const loadMore = useCallback(() => {
    if (tab === "saved") return;
    const entry = remote[category];
    if (entry?.status === "loading") return;
    if (entry && entry.status !== "error" && entry.page >= entry.totalPages) return;
    if (scopedReels.length >= SHORT_REEL_MAX_CLIPS) return;
    void loadPage(category, (entry?.page ?? 0) + 1, categoryQuery(category));
  }, [tab, remote, category, scopedReels.length, loadPage, categoryQuery]);

  /** Scrolling past the last clip pulls the next page automatically. */
  const canAutoLoad = hasMore && !remoteLoading && remoteEntry?.status !== "error";
  const lastAutoLoadRef = useRef(0);
  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const container = feedRef.current;
    const target = endRef.current;
    if (!container || !target || !canAutoLoad) return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        // One page per arrival at the end card, so a duplicate-heavy reply
        // cannot chain-fetch the whole catalogue at once.
        const now = Date.now();
        if (now - lastAutoLoadRef.current < 1200) return;
        lastAutoLoadRef.current = now;
        loadMore();
      },
      { root: container, rootMargin: "0px 0px 320px 0px", threshold: 0.01 },
    );
    observer.observe(target);
    return () => observer.disconnect();
  }, [canAutoLoad, loadMore, reels.length]);

  const activate = useCallback((id: string) => {
    activeIdRef.current = id;
    setActiveId(id);
  }, []);

  /** Manual stop: unmount the player and keep this clip paused while it stays in view. */
  const stopReel = useCallback((id: string) => {
    pausedIdRef.current = id;
    activeIdRef.current = null;
    setActiveId(null);
  }, []);

  /** Auto-advance: whichever clip fills the feed plays itself, TikTok-style.
   *  Only runs after the age gate — no player mounts before consent. */
  useEffect(() => {
    if (!ageConfirmed || typeof IntersectionObserver === "undefined") return;
    const container = feedRef.current;
    if (!container) return;
    const ratios = new Map<string, number>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.reelId;
          if (!id) continue;
          const ratio = entry.isIntersecting ? entry.intersectionRatio : 0;
          ratios.set(id, ratio);
          // A stopped clip may auto-play again once it fully leaves the feed.
          if (ratio === 0 && pausedIdRef.current === id) pausedIdRef.current = null;
        }
        const next = pickActiveReel(ratios, pausedIdRef.current);
        if (next && next !== activeIdRef.current) activate(next);
      },
      { root: container, threshold: [0, 0.3, 0.6, 0.9] },
    );
    for (const node of container.querySelectorAll<HTMLElement>("[data-reel-id]")) observer.observe(node);
    return () => observer.disconnect();
  }, [ageConfirmed, reels, activate]);

  /** Drop a playing clip from the feed when its tab/filter no longer holds it. */
  useEffect(() => {
    if (!activeId) return;
    if (reels.some((reel) => reel.id === activeId)) return;
    activeIdRef.current = null;
    setActiveId(null);
  }, [activeId, reels]);

  /** A category filter that no longer matches the loaded catalogue falls back to All. */
  useEffect(() => {
    if (category === "all") return;
    if (categories.some((item) => item.slug === category)) return;
    setCategory("all");
  }, [category, categories]);

  /** Escape closes the phone category drawer. */
  useEffect(() => {
    if (!showCategorySheet) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowCategorySheet(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showCategorySheet]);

  /** Background tabs must not keep streaming an embedded player. */
  useEffect(() => {
    const onVisibilityChange = () => {
      if (!document.hidden) return;
      activeIdRef.current = null;
      setActiveId(null);
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => document.removeEventListener("visibilitychange", onVisibilityChange);
  }, []);

  const goToIndex = useCallback((index: number) => {
    const container = feedRef.current;
    if (!container) return;
    const slides = container.querySelectorAll<HTMLElement>("[data-reel-id]");
    if (!slides.length) return;
    const target = slides[Math.min(Math.max(index, 0), slides.length - 1)];
    const reduceMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    container.scrollTo({ top: target.offsetTop, behavior: reduceMotion ? "auto" : "smooth" });
  }, []);

  const resetFeedPosition = () => {
    pausedIdRef.current = null;
    activeIdRef.current = null;
    setActiveId(null);
    feedRef.current?.scrollTo({ top: 0 });
  };

  const selectTab = (next: FeedTab) => {
    if (next === tab) return;
    setTab(next);
    // Saved clips carry no tags, so the category filter only applies to catalogue feeds.
    if (next === "saved") setCategory("all");
    resetFeedPosition();
  };

  /** Category filter: restarts the feed at the top; Saved jumps back to For You. */
  const selectCategory = (slug: string) => {
    setShowCategorySheet(false);
    if (slug === category && tab !== "saved") return;
    setCategory(slug);
    if (tab === "saved") setTab("foryou");
    resetFeedPosition();
  };

  const play = useCallback(
    (reel: ShortReel) => {
      if (!ageConfirmed) confirmAge();
      pausedIdRef.current = null;
      activate(reel.id);
    },
    [ageConfirmed, activate],
  );

  const handleThumbError = useCallback((src: string) => {
    setFailedThumbs((items) => (items.includes(src) ? items : [...items, src]));
  }, []);

  const save = useCallback(
    (reel: ShortReel) => {
      const next = toggleSavedVideo(reel);
      const isSaved = next.some((video) => video.id === reel.id);
      setSaved(next);
      onShowToast(isSaved ? "Saved to your short videos." : "Removed from saved.");
    },
    [onShowToast],
  );

  const share = useCallback(async (reel: ShortReel) => {
    const url = siteUrlForPath(externalVideoPath(reel.id));
    if (navigator.share) {
      try {
        await navigator.share({ title: reel.title, url });
      } catch {
        /* the share sheet was dismissed */
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(url);
      onShowToast("Link copied to clipboard.");
    } catch {
      onShowToast("Could not copy the link.", undefined, true);
    }
  }, [onShowToast]);

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable='true']")) return;
    switch (event.key) {
      case "ArrowDown":
      case "PageDown":
        event.preventDefault();
        goToIndex(activeIndex + 1);
        break;
      case "ArrowUp":
      case "PageUp":
        event.preventDefault();
        goToIndex(activeIndex <= 0 ? 0 : activeIndex - 1);
        break;
      case "Home":
        event.preventDefault();
        goToIndex(0);
        break;
      case "End":
        event.preventDefault();
        goToIndex(reels.length - 1);
        break;
      case " ":
      case "Spacebar": {
        if (!activeReel) break;
        event.preventDefault();
        if (activeId === activeReel.id) stopReel(activeReel.id);
        else play(activeReel);
        break;
      }
      default:
        break;
    }
  };

  const queued = reels
    .map((reel, index) => ({ reel, index }))
    .filter((item) => item.index !== activeIndex)
    .slice(0, 40);

  const emptyState = (() => {
    if (tab === "saved") {
      return (
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-slate-900/70 p-6 text-center backdrop-blur">
          <Bookmark className="mx-auto h-10 w-10 text-amber-300" aria-hidden="true" />
          <h3 className="mt-3 text-base font-black text-white">No saved clips yet</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Tap the bookmark on any reel and it lands here, ready to replay.
          </p>
          <button
            type="button"
            onClick={() => selectTab("foryou")}
            className="mt-4 rounded-2xl bg-white px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-slate-200"
          >
            Back to For You
          </button>
        </div>
      );
    }
    if (remoteLoading || (!remoteEntry && scopedReels.length === 0)) {
      return (
        <div role="status" className="w-full max-w-sm px-6 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-fuchsia-400" aria-hidden="true" />
          <p className="mt-3 text-sm font-bold text-slate-300">Loading short videos…</p>
          <p className="mt-1 text-xs text-slate-500">
            Pulling up to {SHORT_REEL_PAGE_SIZE} clips of five minutes or less from the live catalog.
          </p>
        </div>
      );
    }
    if (remoteEntry?.status === "error") {
      return (
        <div className="w-full max-w-sm rounded-3xl border border-amber-500/25 bg-amber-950/20 p-6 text-center backdrop-blur">
          <ShieldAlert className="mx-auto h-9 w-9 text-amber-300" aria-hidden="true" />
          <h3 className="mt-3 text-base font-black text-white">Could not load short videos</h3>
          <p role="alert" className="mt-1 text-xs leading-relaxed text-amber-100/80">
            {remoteEntry.error}
          </p>
          <div className="mt-4 flex flex-col items-center gap-2.5">
            <button
              type="button"
              onClick={loadMore}
              className="rounded-2xl bg-white px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-slate-200"
            >
              Try again
            </button>
            <Link href={browseAllHref} className="text-xs font-bold text-white/60 transition hover:text-white">
              Browse all videos →
            </Link>
          </div>
        </div>
      );
    }
    if (category !== "all") {
      return (
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-slate-900/70 p-6 text-center backdrop-blur">
          <Film className="mx-auto h-10 w-10 text-fuchsia-300" aria-hidden="true" />
          <h3 className="mt-3 text-base font-black text-white">No clips in this category</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Nothing under five minutes is tagged #{categoryNames.get(category) ?? category} right now.
          </p>
          <button
            type="button"
            onClick={() => selectCategory("all")}
            className="mt-4 rounded-2xl bg-white px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-slate-200"
          >
            Show all reels
          </button>
        </div>
      );
    }
    return (
      <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-slate-900/70 p-6 text-center backdrop-blur">
        <Film className="mx-auto h-10 w-10 text-fuchsia-300" aria-hidden="true" />
        <h3 className="mt-3 text-base font-black text-white">No short videos yet</h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-400">
          The catalog has no clips at or under five minutes right now. Browse the full catalog instead.
        </p>
        <Link
          href={browseAllHref}
          className="mt-4 inline-block rounded-2xl bg-white px-4 py-2.5 text-xs font-black text-slate-950 transition hover:bg-slate-200"
        >
          Browse all videos
        </Link>
      </div>
    );
  })();

  return (
    <div>
      <section
        id="reels-feed"
        aria-label="VibeReels"
        className="relative -mx-4 -mt-6 flex h-[calc(100dvh-68px)] min-h-[540px] w-full flex-col overflow-hidden bg-[#05060a] sm:-mx-6 sm:-mt-8 sm:min-h-[600px] lg:-mx-8"
      >
        <h1 className="sr-only">VibeReels — short videos and creator reels under five minutes</h1>
        {/* Ambient backdrop: blurred poster of the playing clip on tablet+ */}
        {backdropSrc ? (
          <div aria-hidden="true" className="pointer-events-none absolute inset-0 hidden md:block">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={backdropSrc}
              alt=""
              referrerPolicy="no-referrer"
              className="h-full w-full scale-125 object-cover opacity-25 blur-3xl"
            />
            <div className="absolute inset-0 bg-gradient-to-b from-slate-950/70 via-slate-950/85 to-black" />
          </div>
        ) : (
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 hidden bg-[radial-gradient(circle_at_50%_-10%,rgba(168,85,247,0.22),transparent_62%)] md:block"
          />
        )}

        {/* Stage header: brand, feed tabs, catalogue link */}
        <header
          inert={!ageConfirmed}
          className="relative z-30 flex h-14 shrink-0 items-center gap-2 border-b border-white/10 bg-slate-950/80 px-3 backdrop-blur-xl sm:gap-4 sm:px-5"
        >
          <Link href="/" className="flex shrink-0 items-center gap-2">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-tr from-fuchsia-500 via-rose-500 to-indigo-500 text-[11px] font-black text-white shadow-lg shadow-fuchsia-500/30">
              VP
            </span>
            <span className="hidden text-sm font-black tracking-tight text-white sm:inline">VibeReels</span>
            <span className="hidden rounded-full border border-fuchsia-400/40 bg-fuchsia-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-fuchsia-200 md:inline">
              18+
            </span>
          </Link>

          <div
            role="tablist"
            aria-label="Reels feeds"
            className="no-scrollbar flex min-w-0 flex-1 items-center justify-center gap-0.5 overflow-x-auto"
          >
            {TABS.map(({ id, label, Icon }) => {
              const isCurrent = tab === id;
              const badge = id === "saved" ? savedReels.length : null;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={isCurrent}
                  onClick={() => selectTab(id)}
                  className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1.5 text-[10px] font-black transition sm:px-3.5 sm:text-xs ${
                    isCurrent
                      ? "bg-white text-slate-950 shadow-[0_4px_16px_rgba(255,255,255,0.18)]"
                      : "text-white/60 hover:bg-white/10 hover:text-white"
                  }`}
                >
                  <Icon className="h-3 w-3 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                  {label}
                  {badge ? (
                    <span
                      className={`rounded-full px-1.5 text-[10px] tabular-nums ${
                        isCurrent ? "bg-slate-950/10 text-slate-900" : "bg-white/10 text-white/70"
                      }`}
                    >
                      {badge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowCategorySheet(true)}
            aria-label="Browse categories"
            aria-expanded={showCategorySheet}
            className="relative grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/15 bg-white/10 text-white transition hover:bg-white/20 md:hidden"
          >
            <LayoutList className="h-4 w-4" aria-hidden="true" />
            {category !== "all" && (
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-fuchsia-400 ring-2 ring-slate-950" />
            )}
          </button>

          <Link
            href={browseAllHref}
            aria-label="Browse all videos"
            className="grid h-8 w-8 shrink-0 place-items-center rounded-full border border-white/15 bg-white/10 text-white transition hover:bg-white/20 sm:hidden"
          >
            <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
          </Link>

          <div className="hidden shrink-0 items-center gap-2 sm:flex">
            <span className="hidden text-[10px] font-black uppercase tracking-wider text-white/35 md:inline">
              {reels.length}
              {hasMore ? "+" : ""} clips · ≤5 min
            </span>
            <Link
              href={browseAllHref}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 text-[11px] font-black text-white transition hover:bg-white/20"
            >
              Browse all <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </header>

        {/* Compact category filter for phones and tablets */}
        {(mobileCategories.length > 0 || category !== "all") && (
          <nav
            aria-label="Categories"
            inert={!ageConfirmed}
            className="no-scrollbar relative z-20 flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/10 bg-slate-950/70 px-3 py-2 backdrop-blur md:hidden"
          >
            <button
              type="button"
              aria-pressed={category === "all"}
              onClick={() => selectCategory("all")}
              className={`shrink-0 rounded-full border px-2.5 py-1 text-[11px] font-black transition ${
                category === "all"
                  ? "border-fuchsia-300/70 bg-fuchsia-500/25 text-white"
                  : "border-white/10 bg-white/[0.06] text-white/60 hover:text-white"
              }`}
            >
              All
            </button>
            {mobileCategories.map((item) => (
              <button
                key={item.slug}
                type="button"
                aria-pressed={category === item.slug}
                onClick={() => selectCategory(item.slug)}
                className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                  category === item.slug
                    ? "border-fuchsia-300/70 bg-fuchsia-500/25 text-white"
                    : "border-white/10 bg-white/[0.06] text-white/60 hover:text-white"
                }`}
              >
                #{item.name}
                {remote[item.slug]?.status === "loading" ? (
                  <Loader2 className="h-3 w-3 animate-spin text-fuchsia-300" aria-hidden="true" />
                ) : (
                  <span className="text-[9px] font-black tabular-nums opacity-50">{item.count}</span>
                )}
              </button>
            ))}
            {keywordCloud.length > 0 && (
              <a
                href="#reel-keywords"
                className="ml-1 shrink-0 rounded-full border border-fuchsia-400/30 bg-fuchsia-500/15 px-2.5 py-1 text-[11px] font-black text-fuchsia-100 transition hover:bg-fuchsia-500/25"
              >
                Keywords
              </a>
            )}
            <Link
              href="/discover/external/category/"
              className="shrink-0 rounded-full border border-white/10 bg-white/[0.03] px-2.5 py-1 text-[11px] font-bold text-white/45 transition hover:text-white"
            >
              More
            </Link>
          </nav>
        )}

        {/* Stage body: category rail, snapping feed, desktop queue */}
        <div
          inert={!ageConfirmed}
          className="relative z-10 flex min-h-0 flex-1 justify-center md:gap-3 md:px-3 md:py-3 lg:gap-4 lg:px-4 lg:py-4 xl:gap-5 xl:px-6 xl:py-5"
        >
          {categories.length > 0 && (
            <CategoryRail
              className="hidden w-[176px] shrink-0 md:flex lg:w-[168px] xl:w-[204px]"
              total={categories.length}
              allCount={allClips.length}
              activeSlug={category}
              groups={categoryGroups}
              isLoading={(slug) => remote[slug]?.status === "loading"}
              search={categorySearch}
              onSearch={setCategorySearch}
              onSelect={selectCategory}
              keywordHref={keywordCloud.length > 0 ? "#reel-keywords" : undefined}
            />
          )}

          <div className="relative h-full w-full max-w-[520px] lg:h-full">
            <div
              ref={feedRef}
              tabIndex={0}
              role="region"
              onKeyDown={handleKeyDown}
              aria-label="Reels feed. Arrow keys move between clips, space pauses."
              className="no-scrollbar relative h-full w-full snap-y snap-mandatory overflow-y-auto overscroll-contain bg-black lg:rounded-[28px] lg:border lg:border-white/10 lg:shadow-[0_30px_80px_rgba(0,0,0,0.65)]"
            >
              {reels.length === 0 ? (
                <div className="flex h-full w-full items-center justify-center p-6">{emptyState}</div>
              ) : (
                reels.map((reel, index) => (
                  <ReelSlide
                    key={reel.id}
                    reel={reel}
                    index={index}
                    total={reels.length}
                    isActive={activeId === reel.id}
                    isSaved={savedIds.includes(reel.id)}
                    ageConfirmed={ageConfirmed}
                    failedThumbs={failedThumbs}
                    onPlay={play}
                    onStop={stopReel}
                    onSave={save}
                    onShare={share}
                    onThumbError={handleThumbError}
                  />
                ))
              )}

              {reels.length > 0 && tab !== "saved" && (
                <article className="relative flex h-full w-full shrink-0 snap-start snap-always flex-col items-center justify-center gap-4 bg-[#08070c] px-8 pb-20 text-center">
                  <span className="grid h-16 w-16 place-items-center rounded-3xl border border-white/10 bg-gradient-to-tr from-fuchsia-600/25 via-rose-500/20 to-indigo-600/25 text-fuchsia-200 shadow-2xl">
                    {remoteLoading ? (
                      <Loader2 className="h-7 w-7 animate-spin" aria-hidden="true" />
                    ) : (
                      <Sparkles className="h-7 w-7" aria-hidden="true" />
                    )}
                  </span>
                  <div>
                    <h2 className="text-lg font-black text-white">
                      {remoteLoading ? "Loading more clips…" : hasMore ? "Keep scrolling" : "You're all caught up"}
                    </h2>
                    <p className="mx-auto mt-1.5 max-w-[15rem] text-xs font-semibold leading-relaxed text-white/50">
                      {reels.length} clips loaded
                      {category === "all"
                        ? " across every category"
                        : ` in #${categoryNames.get(category) ?? category}`}
                      {hasMore ? " — the catalogue has plenty more." : "."}
                    </p>
                  </div>
                  {remoteEntry?.status === "error" && (
                    <p role="alert" className="max-w-[16rem] text-[11px] leading-relaxed text-amber-200/85">
                      {remoteEntry.error}
                    </p>
                  )}
                  {hasMore ? (
                    <button
                      type="button"
                      onClick={loadMore}
                      disabled={remoteLoading}
                      className="rounded-2xl bg-white px-5 py-2.5 text-xs font-black text-slate-950 transition hover:bg-slate-200 disabled:cursor-progress disabled:opacity-60"
                    >
                      {remoteEntry?.status === "error" ? "Try again" : "Load more clips"}
                    </button>
                  ) : (
                    <Link
                      href={browseAllHref}
                      className="rounded-2xl bg-white px-5 py-2.5 text-xs font-black text-slate-950 transition hover:bg-slate-200"
                    >
                      Browse the full catalogue
                    </Link>
                  )}
                  <div ref={endRef} aria-hidden="true" className="absolute bottom-6 left-1/2 h-2 w-2 -translate-x-1/2" />
                </article>
              )}
            </div>

            {/* Feed progress: shares a boundary with the rounded player frame */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-30 h-1 overflow-hidden bg-white/10 lg:rounded-b-[28px]"
            >
              <div
                className="h-full bg-gradient-to-r from-fuchsia-500 via-rose-500 to-indigo-400 transition-[width] duration-500 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          <aside className="hidden h-full w-[250px] shrink-0 flex-col lg:flex xl:w-[300px] 2xl:w-[320px]">
            <div className="flex items-start justify-between pb-2">
              <div>
                <h2 className="text-[11px] font-black uppercase tracking-[0.16em] text-white/45">Up next</h2>
                <p className="text-[11px] font-semibold text-white/30">
                  {reels.length} clips in {tab === "saved" ? "saved" : "this feed"}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => goToIndex(activeIndex <= 0 ? 0 : activeIndex - 1)}
                  disabled={activeIndex <= 0}
                  aria-label="Previous clip"
                  className="grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-white/5 text-white/70 transition enabled:hover:bg-white/15 disabled:opacity-30"
                >
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => goToIndex(activeIndex + 1)}
                  disabled={reels.length === 0 || activeIndex >= reels.length - 1}
                  aria-label="Next clip"
                  className="grid h-8 w-8 place-items-center rounded-full border border-white/10 bg-white/5 text-white/70 transition enabled:hover:bg-white/15 disabled:opacity-30"
                >
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <ol aria-label="More clips in this feed" className="custom-scrollbar min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
              {queued.length === 0 ? (
                <li className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-center text-[11px] font-semibold text-white/45">
                  {reels.length === 0 ? "Nothing queued yet." : "Nothing queued — this is the only clip in the feed."}
                </li>
              ) : (
                queued.map(({ reel, index }) => {
                  const thumbnail = reel.default_thumb?.src ?? "";
                  const showThumb = Boolean(ageConfirmed && thumbnail && !failedThumbs.includes(thumbnail));
                  return (
                    <li key={reel.id}>
                      <button
                        type="button"
                        onClick={() => goToIndex(index)}
                        className="flex w-full items-center gap-2.5 rounded-xl p-1.5 text-left transition hover:bg-white/[0.07] focus-visible:bg-white/[0.07]"
                      >
                        <span className="relative block h-[66px] w-12 shrink-0 overflow-hidden rounded-lg bg-slate-800">
                          {showThumb ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={thumbnail}
                              alt=""
                              loading="lazy"
                              decoding="async"
                              referrerPolicy="no-referrer"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="grid h-full w-full place-items-center text-slate-500">
                              <Film className="h-4 w-4" aria-hidden="true" />
                            </span>
                          )}
                          <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 text-[9px] font-bold text-white">
                            {formatDuration(reel)}
                          </span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 block text-[12px] font-bold leading-tight text-white/90">
                            {reel.title}
                          </span>
                          <span className="mt-1 block text-[10px] font-semibold text-white/40">
                            {formatVideoCardViews(reel.views)} views
                            {reel.categories[0] ? ` · #${reel.categories[0].name}` : ""}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })
              )}
            </ol>

            <div className="mt-2 flex items-start gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-[10px] leading-relaxed text-white/45">
              <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span>
                Short clips (≤5 min) from the validated third-party catalog. Press <kbd className="rounded bg-white/10 px-1 font-sans">↑</kbd>{" "}
                <kbd className="rounded bg-white/10 px-1 font-sans">↓</kbd> to skip, <kbd className="rounded bg-white/10 px-1 font-sans">space</kbd> to pause.
              </span>
            </div>
          </aside>
        </div>

        {showCategorySheet && (
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Categories"
            inert={!ageConfirmed}
            className="absolute inset-0 z-40 flex md:hidden"
          >
            <button
              type="button"
              aria-label="Close categories"
              onClick={() => setShowCategorySheet(false)}
              className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm"
            />
            <div className="relative flex h-full w-[292px] max-w-[86%] flex-col border-r border-white/10 bg-slate-950/95 px-3 py-3 shadow-[12px_0_48px_rgba(0,0,0,0.65)]">
              <CategoryRail
                className="min-h-0 flex-1"
                total={categories.length}
                allCount={allClips.length}
                activeSlug={category}
                groups={categoryGroups}
                isLoading={(slug) => remote[slug]?.status === "loading"}
                search={categorySearch}
                onSearch={setCategorySearch}
                onSelect={selectCategory}
                onClose={() => setShowCategorySheet(false)}
                keywordHref={keywordCloud.length > 0 ? "#reel-keywords" : undefined}
              />
            </div>
          </div>
        )}

        {!ageConfirmed && <AgeGate onConfirm={confirmAge} browseHref={browseAllHref} />}
      </section>

      {keywordCloud.length > 0 && (
        <section
          id="reel-keywords"
          aria-labelledby="reel-keywords-title"
          className="mx-auto mt-10 w-full max-w-5xl rounded-3xl border border-white/10 bg-slate-950/60 p-5 shadow-[0_24px_60px_rgba(2,6,23,0.6)] sm:p-7"
        >
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[10px] font-black uppercase tracking-[0.18em] text-fuchsia-300/80">Keywords</p>
              <h2 id="reel-keywords-title" className="mt-1 text-xl font-black text-white">
                Every topic in this short-video catalogue
              </h2>
              <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">
                {keywordCloud.length} keywords and category tags carried by the clips in this feed, ranked by how many clips
                use them. Open one to jump to its category page or a catalogue search.
              </p>
            </div>
            <a
              href="#reels-feed"
              className="rounded-full border border-white/15 bg-white/[0.06] px-3 py-1.5 text-[11px] font-black text-white/70 transition hover:border-white/30 hover:text-white"
            >
              ↑ Back to the feed
            </a>
          </div>

          <ul className="mt-5 flex flex-wrap gap-1.5">
            {keywordCloud.map((keyword) => {
              const categoryHref = keyword.slug ? externalCategoryPath(keyword.slug) : "";
              return (
                <li key={`${keyword.slug ?? "q"}:${keyword.label}`}>
                  <Link
                    href={categoryHref || keywordSearchHref(keyword.label)}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition ${
                      categoryHref
                        ? "border-fuchsia-400/30 bg-fuchsia-500/10 text-fuchsia-100 hover:border-fuchsia-300/70 hover:bg-fuchsia-500/20"
                        : "border-white/10 bg-white/[0.05] text-white/70 hover:border-white/25 hover:text-white"
                    }`}
                  >
                    #{keyword.label}
                    <span className="text-[9px] font-black tabular-nums opacity-50">{keyword.count}</span>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
