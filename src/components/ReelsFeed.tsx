"use client";

import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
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
import { FEATURED_KEYWORDS, REELS_KEYWORD_PARAM, reelsKeywordHref } from "@/lib/eporner/featured-keywords";
import { normalizeLiveVideos } from "@/lib/eporner/live-catalog";
import { dropRemovedSavedVideos } from "@/lib/eporner/removed-videos";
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
import {
  cleanKeyword,
  collectReelKeywords,
  describesAbuse,
  keywordSearchHref,
  unfitToFeature,
  type ReelKeyword,
} from "@/lib/eporner/reel-keywords";
import { legacyVideoPath, sortPath } from "@/lib/eporner/static-routes";
import { siteUrlForPath } from "@/lib/seo/jsonld";

interface Props {
  shortVideos: ShortReel[];
  /** The provider's category list (built at build time) for the left rail. */
  catalogCategories?: ReelCategoryOption[];
  /** Ranked keywords carried by the snapshot clips, for the keyword cloud. */
  keywords?: ReelKeyword[];
  onShowToast: (message: string, points?: number, error?: boolean) => void;
}

/** The provider pages loaded for one feed: "all", or a topic in lower case. */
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

/** Phone category chips: a 44px-high tap area around a smaller pill. */
const CHIP_TAP = "group flex h-11 shrink-0 items-center";
const CHIP = "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs transition";
const CHIP_ON = "border-fuchsia-300/70 bg-fuchsia-500/25 text-white";
const CHIP_OFF = "border-white/10 bg-white/[0.06] text-white/70 group-hover:text-white";

/** White call-to-action in the empty, error and end states. Put its label in a
 *  `CTA_LABEL` span: globals.css resets the font on `<button>` itself, so text
 *  utilities placed on a button have no effect. */
const CTA = "inline-flex min-h-11 items-center rounded-2xl bg-white px-5 text-slate-950 transition hover:bg-slate-200";
const CTA_LABEL = "text-xs font-black";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const scrollMotion = (): ScrollBehavior =>
  window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";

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
  /** The topic being played, or "" in the main feed. */
  topic: string;
  /** Plays another topic; "" returns to every clip. */
  onTopic: (name: string) => void;
  onPlay: (reel: ShortReel) => void;
  onStop: (id: string) => void;
  onSave: (reel: ShortReel) => void;
  onShare: (reel: ShortReel) => void;
  onThumbError: (src: string) => void;
}

/** A tag that plays its topic in this feed. As a real link it can also be opened in a
 *  new tab or copied. */
function TopicLink({
  name,
  onTopic,
  className,
  children,
}: {
  name: string;
  onTopic: (name: string) => void;
  className: string;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={reelsKeywordHref(name)}
      prefetch={false}
      onClick={(event) => {
        if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onTopic(name);
      }}
      className={className}
    >
      {children}
    </Link>
  );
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
      className="group flex w-14 flex-col items-center gap-1 text-white focus:outline-none max-[359px]:w-12"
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
  topic,
  onTopic,
  onPlay,
  onStop,
  onSave,
  onShare,
  onThumbError,
}: SlideProps) {
  const thumbnail = reel.default_thumb?.src ?? "";
  const showThumbnail = Boolean(ageConfirmed && thumbnail && !failedThumbs.includes(thumbnail));
  const tags = [
    ...new Map(
      [...reel.categories.map((category) => category.name), ...reel.keywords]
        .filter((name) => cleanKeyword(name))
        .map((name) => [name.toLowerCase(), name]),
    ).values(),
  ]
    .filter((name) => name.toLowerCase() !== topic.toLowerCase())
    .slice(0, 5);
  const sourceUrl = reel.url?.startsWith("https://") ? reel.url : "https://www.eporner.com/";
  const rating = formatRating(reel.rate);
  const added = formatAdded(reel.added);

  return (
    <article
      data-reel-id={reel.id}
      aria-roledescription="slide"
      aria-label={`${index + 1} of ${total}`}
      className="reel-slide relative h-full w-full shrink-0 snap-start snap-always overflow-hidden bg-black"
    >
      {isActive ? (
        <>
          {showThumbnail && (
            // Blurred poster fills the frame around the 16:9 player.
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={thumbnail}
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 h-full w-full scale-110 object-cover opacity-60 blur-2xl"
            />
          )}
          <div aria-hidden="true" className="absolute inset-0 bg-gradient-to-t from-black/85 via-black/40 to-black/50" />
          <div className="relative flex min-h-0 items-center [grid-area:player]">
            <iframe
              src={withAutoplayParam(reel.embed)}
              title={`${reel.title} player`}
              className="aspect-video max-h-full w-full border-0 bg-black"
              allow="fullscreen; autoplay; encrypted-media; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        </>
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
          {/* Scrims keep the counters and the caption legible over bright posters. */}
          <div
            aria-hidden="true"
            className="absolute inset-x-0 top-0 h-24 bg-gradient-to-b from-black/75 via-black/25 to-transparent"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black via-black/70 to-transparent reel-wide:left-auto reel-wide:h-full reel-wide:w-3/5 reel-wide:bg-gradient-to-l"
          />
          {/* Centred where the player will be; the ::after makes the whole clip tappable. */}
          <button
            type="button"
            onClick={() => onPlay(reel)}
            aria-label={`Play ${reel.title}`}
            className="group z-10 flex flex-col items-center justify-center gap-3 [grid-area:player] after:absolute after:inset-0 after:-z-10 after:transition hover:after:bg-black/20"
          >
            <span className="grid h-16 w-16 place-items-center rounded-full border border-white/30 bg-white/15 text-white shadow-2xl backdrop-blur-md transition group-hover:scale-105 group-hover:bg-white/25">
              <Play className="ml-0.5 h-7 w-7 fill-current" />
            </span>
            <span className="rounded-full bg-black/55 px-3 py-1 text-[11px] font-black uppercase tracking-wider text-white/80 backdrop-blur">
              {showThumbnail ? "Tap to play" : ageConfirmed ? "No preview · tap to play" : "Preview hidden until 18+ confirmed"}
            </span>
          </button>
        </>
      )}

      {/* Counters and stop button */}
      <div className="pointer-events-none z-20 flex h-14 items-center justify-between gap-2 px-3 [grid-area:top] reel-compact:h-12">
        <div className="flex min-w-0 items-center gap-1.5 whitespace-nowrap">
          {topic && (
            <button
              type="button"
              onClick={() => onTopic("")}
              aria-label={`Leave #${topic} and show all reels`}
              className="pointer-events-auto relative flex min-w-0 items-center gap-1 rounded-md bg-white px-2 py-1 text-slate-950 shadow-lg transition after:absolute after:-inset-y-2.5 after:inset-x-0 hover:bg-slate-200"
            >
              <span className="truncate text-[11px] font-black">#{topic}</span>
              <X className="h-3 w-3 shrink-0" aria-hidden="true" />
            </button>
          )}
          <span
            className={`rounded-md bg-black/60 px-2 py-1 text-[11px] font-black tabular-nums text-white backdrop-blur ${
              topic ? "reel-wide:@max-[719px]/reel:hidden" : ""
            }`}
          >
            {index + 1} / {total}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-md bg-black/60 px-2 py-1 text-[11px] font-bold text-white backdrop-blur ${
              topic ? "reel-wide:hidden" : ""
            }`}
          >
            <Clock3 className="h-3 w-3" aria-hidden="true" />
            {formatDuration(reel)}
          </span>
          {isActive && (
            <span
              className={`inline-flex items-center gap-1.5 rounded-md bg-fuchsia-600/90 px-2 py-1 text-[11px] font-black uppercase tracking-wider text-white shadow-lg shadow-fuchsia-900/40 reel-wide:hidden ${
                topic ? "@max-[479px]/reel:hidden" : ""
              }`}
            >
              <span className="reel-equalizer text-white" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              Playing
            </span>
          )}
        </div>
        {isActive && (
          <button
            type="button"
            onClick={() => onStop(reel.id)}
            aria-label="Stop playback"
            className="pointer-events-auto grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/15 bg-black/60 text-white backdrop-blur transition hover:bg-black/85"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Caption. In a compact frame the tags get one line, at the end of the views line
          or on phones above the title, or go if the player would have to shrink for it. */}
      <div className="pointer-events-none z-20 flex min-w-0 flex-col self-end pb-[max(1.15rem,env(safe-area-inset-bottom))] pl-4 pr-2 pt-2 [grid-area:caption] reel-compact:flex-row reel-compact:flex-wrap reel-compact:items-center reel-compact:gap-x-3 reel-compact:pb-[max(0.75rem,env(safe-area-inset-bottom))] reel-wide:pb-2">
        {tags.length > 0 && (
          // The padding inside the clipped line keeps the tags' taller tap area.
          <div className="pointer-events-auto mb-2 flex flex-wrap items-center gap-1.5 reel-compact:-mb-2 reel-compact:h-[43px] reel-compact:min-w-0 reel-compact:gap-y-4 reel-compact:overflow-hidden reel-compact:py-2 reel-compact:@min-[640px]/reel:order-last reel-compact:@min-[640px]/reel:-mt-0.5 reel-compact:@min-[640px]/reel:flex-1 reel-compact:@max-[639px]/reel:-mt-2 reel-compact:@max-[639px]/reel:mb-0 reel-compact:@max-[639px]/reel:w-full reel-compact:@max-[639px]/reel:reel-tight:hidden reel-wide:hidden">
            {tags.map((name) => (
              <TopicLink
                key={name}
                name={name}
                onTopic={onTopic}
                className="relative rounded-full border border-fuchsia-300/25 bg-fuchsia-500/15 px-2.5 py-1 text-[11px] font-bold text-white/90 backdrop-blur-sm transition after:absolute after:-inset-y-2 after:inset-x-0 hover:border-fuchsia-300/70 hover:bg-fuchsia-500/25 hover:text-white"
              >
                #{name}
              </TopicLink>
            ))}
          </div>
        )}
        <h2 className="line-clamp-2 text-[15px] font-bold leading-snug text-white [text-shadow:0_1px_14px_rgba(0,0,0,0.65)] reel-compact:w-full reel-wide:[@container_reel_(min-height:250px)]:line-clamp-3">
          {reel.title}
        </h2>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-semibold text-white/70 reel-compact:-mr-2 reel-compact:gap-x-2">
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
          {added && <span className="reel-compact:hidden">{added}</span>}
          {/* The provider's terms: a page that shows the player links back to the video there. */}
          <a
            href={sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="pointer-events-auto relative inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-white/35 bg-white/15 px-2.5 py-1 font-bold text-white transition after:absolute after:-inset-y-2 after:inset-x-0 hover:border-white/70 hover:bg-white/25"
          >
            Watch on Eporner <ExternalLink className="h-3 w-3 max-[359px]:hidden" aria-hidden="true" />
          </a>
        </div>
      </div>

      {/* Actions: a rail beside the caption, or a row when the frame is short */}
      <div className="z-20 flex flex-col items-center gap-2.5 self-end pb-[max(1.15rem,env(safe-area-inset-bottom))] pr-2 pt-2 [grid-area:actions] reel-compact:flex-row reel-compact:gap-0 reel-compact:pb-[max(0.75rem,env(safe-area-inset-bottom))] reel-wide:pb-3 reel-wide:pl-2 reel-wide:pt-0">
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
          // Works for every clip. The permanent page exists only while a video is in the daily build.
          href={legacyVideoPath(reel.id)}
          aria-label={`Open the full listing for ${reel.title}`}
          className="group flex w-14 flex-col items-center gap-1 text-white max-[359px]:w-12"
        >
          <span className="grid h-11 w-11 place-items-center rounded-full border border-white/15 bg-black/55 backdrop-blur-md transition group-hover:scale-105 group-hover:bg-black/75">
            <Info className="h-5 w-5" aria-hidden="true" />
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

/** Something to play clips about: a featured keyword, a category, or a tag on a clip. */
interface Topic {
  name: string;
  /** The name in lower case, as in the address and in `remote`. */
  key: string;
  count: number;
  featured: boolean;
}

const byCount = (a: Topic, b: Topic) => b.count - a.count || a.name.localeCompare(b.name);
/** So that "60fps" finds "60 FPS". */
const squash = (value: string) => value.toLowerCase().replace(/[\s-]+/g, "");

function CategoryRail({
  total,
  allCount,
  active,
  groups,
  isLoading,
  search,
  onSearch,
  onSelect,
  onClose,
  keywordHref,
  browseHref,
  className = "",
}: {
  total: number;
  allCount: number;
  /** Key of the topic being played, or "" for every clip. */
  active: string;
  groups: { featured: Topic[]; withClips: Topic[]; rest: Topic[]; searching: boolean };
  isLoading: (key: string) => boolean;
  search: string;
  onSearch: (value: string) => void;
  onSelect: (name: string) => void;
  /** Set when the list is shown as the phone drawer, which has larger rows. */
  onClose?: () => void;
  /** Anchor to the keyword cloud; omitted while there are no keywords. */
  keywordHref?: string;
  /** Full-catalogue link, for the drawer: phones have no room for it in the header. */
  browseHref?: string;
  className?: string;
}) {
  const allActive = !active;
  const rowSpacing = onClose ? "py-2" : "py-1.5 pointer-coarse:py-2";
  const rowText = onClose ? "text-sm" : "text-[12px]";
  const footerLink = `inline-flex items-center justify-between gap-2 rounded-xl border px-2.5 transition ${
    onClose
      ? "min-h-11 flex-auto text-xs font-bold"
      : "min-h-9 w-full text-[10px] font-black uppercase tracking-wider pointer-coarse:min-h-11"
  }`;
  const groupLabel = "px-2 pb-1 text-[10px] font-black uppercase tracking-[0.18em] text-white/50";
  const row = (item: Topic) => (
    <button
      key={item.key}
      type="button"
      aria-pressed={active === item.key}
      onClick={() => onSelect(item.name)}
      className={`group flex w-full items-center gap-2 rounded-xl px-2 ${rowSpacing} text-left transition ${
        active === item.key
          ? "bg-gradient-to-r from-fuchsia-600/90 to-indigo-600/80 text-white shadow-lg shadow-fuchsia-950/40"
          : "text-white/65 hover:bg-white/[0.07] hover:text-white"
      }`}
    >
      <span
        className={`grid h-7 w-7 shrink-0 place-items-center rounded-lg text-[11px] font-black ${
          active === item.key ? "bg-white/20 text-white" : "bg-white/[0.08] text-white/60 group-hover:text-white"
        }`}
        aria-hidden="true"
      >
        {item.name.slice(0, 1).toUpperCase()}
      </span>
      <span className={`min-w-0 flex-1 truncate font-bold ${rowText}`}>#{item.name}</span>
      {isLoading(item.key) ? (
        <Loader2 role="img" aria-label="Loading clips" className="h-3.5 w-3.5 shrink-0 animate-spin text-fuchsia-300" />
      ) : item.count > 0 ? (
        <span
          className={`rounded-full px-1.5 text-[10px] font-black tabular-nums ${
            active === item.key ? "bg-black/25 text-white" : "bg-white/10 text-white/45"
          }`}
        >
          {item.count}
        </span>
      ) : null}
    </button>
  );

  return (
    <nav aria-label="Categories" className={`flex min-h-0 flex-col ${className}`}>
      {!onClose && (
        <div className="pb-2">
          <h2 className="text-[11px] font-black uppercase tracking-[0.16em] text-white/60">Categories</h2>
          <p className="text-[10px] font-semibold text-white/50">
            {total} tags{allCount > 0 && ` · ${allCount} clips`}
          </p>
        </div>
      )}

      <div className="mb-1.5 flex items-center gap-2">
        <div className="relative min-w-0 flex-1">
          <Search
            className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/50"
            aria-hidden="true"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => onSearch(event.target.value)}
            placeholder="Find a category"
            aria-label="Find a category"
            className={`w-full rounded-xl border border-white/10 bg-white/[0.06] pl-7 pr-2 text-white placeholder:text-white/50 focus:border-fuchsia-400/50 focus:outline-none ${
              onClose ? "h-11 placeholder:text-sm" : "h-9 placeholder:text-xs pointer-coarse:h-11"
            }`}
          />
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            aria-label="Close categories"
            className="grid h-11 w-11 shrink-0 place-items-center rounded-full border border-white/10 bg-white/5 text-white/70 transition hover:bg-white/15"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>

      <div className="custom-scrollbar min-h-0 flex-1 space-y-0.5 overflow-y-auto pr-1">
        <button
          type="button"
          aria-pressed={allActive}
          onClick={() => onSelect("")}
          className={`group flex w-full items-center gap-2 rounded-xl px-2 ${rowSpacing} text-left transition ${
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
          <span className={`min-w-0 flex-1 truncate font-bold ${rowText}`}>All reels</span>
          {allCount > 0 && (
            <span
              className={`rounded-full px-1.5 text-[10px] font-black tabular-nums ${
                allActive ? "bg-black/25 text-white" : "bg-white/10 text-white/45"
              }`}
            >
              {allCount}
            </span>
          )}
        </button>

        {groups.searching ? (
          groups.featured.length + groups.withClips.length + groups.rest.length > 0 ? (
            [...groups.featured, ...groups.withClips, ...groups.rest].map(row)
          ) : (
            <p className="px-2 py-3 text-[11px] font-semibold leading-relaxed text-white/35">
              No category matches “{search.trim()}”.
            </p>
          )
        ) : (
          <>
            {groups.featured.length > 0 && <p className={`${groupLabel} pt-1.5`}>Featured</p>}
            {groups.featured.map(row)}
            {groups.withClips.length > 0 && <p className={`${groupLabel} pt-2.5`}>In this feed</p>}
            {groups.withClips.map(row)}
            <p className={`${groupLabel} pt-2.5`}>All categories</p>
            {groups.rest.map(row)}
            {groups.rest.length === 0 && (
              <p className="px-2 py-2 text-[10px] font-semibold text-white/30">
                Every category already has clips in this feed.
              </p>
            )}
          </>
        )}
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        {keywordHref && (
          <a
            href={keywordHref}
            onClick={onClose}
            className={`${footerLink} border-fuchsia-400/25 bg-fuchsia-500/10 text-fuchsia-100 hover:border-fuchsia-300/60 hover:bg-fuchsia-500/20`}
          >
            All keywords <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </a>
        )}
        <Link
          href="/discover/external/category/"
          className={`${footerLink} border-white/10 bg-white/[0.04] text-white/60 hover:border-fuchsia-400/40 hover:text-white`}
        >
          Category pages <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        </Link>
        {browseHref && (
          <Link
            href={browseHref}
            className={`${footerLink} border-white/10 bg-white/[0.04] text-white/60 hover:border-fuchsia-400/40 hover:text-white`}
          >
            Browse all videos <ArrowUpRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </Link>
        )}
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
      // Scrolls if it ever has to, so the confirm button can always be reached.
      className="absolute inset-0 z-50 flex overflow-y-auto bg-slate-950/80 p-4 backdrop-blur-md"
    >
      <div className="m-auto w-full max-w-sm rounded-3xl border border-white/10 bg-slate-900/85 p-5 text-center shadow-2xl shadow-black/60 sm:p-6 reel-land:max-w-xl reel-land:p-5">
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-gradient-to-tr from-rose-600 via-fuchsia-600 to-indigo-600 text-white shadow-lg shadow-fuchsia-900/40 sm:h-14 sm:w-14 reel-land:hidden">
          <ShieldAlert className="h-7 w-7" aria-hidden="true" />
        </span>
        <h2 id="reels-age-gate-title" className="mt-3 text-xl font-black text-white sm:mt-4 reel-land:mt-0">VibeReels is 18+</h2>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          Short clips of five minutes or less from the validated third-party catalog. Confirm your age to unlock
          previews and playback — clips then autoplay as you scroll.
        </p>
        <button
          type="button"
          onClick={onConfirm}
          className="mt-4 min-h-12 w-full rounded-2xl bg-gradient-to-r from-fuchsia-600 to-indigo-600 px-4 text-white shadow-lg shadow-fuchsia-900/30 transition hover:from-fuchsia-500 hover:to-indigo-500 sm:mt-5"
        >
          <span className="text-sm font-black">I am 18+ — start watching</span>
        </button>
        <Link
          href={browseHref}
          className="mt-1 inline-flex min-h-11 items-center gap-1.5 text-xs font-bold text-slate-400 transition hover:text-white"
        >
          Browse all videos instead <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
        </Link>
        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
          Titles and saved clips stay available without confirmation; previews and players do not load.
        </p>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ feed --- */

/**
 * TikTok-style vertical reel player: a full-bleed stage under the navbar with
 * a snapping full-height feed, tabs, an action rail, keyboard/scroll navigation and an
 * "Up next" queue on desktop. The stage is always exactly as tall as the screen
 * space it has, and each clip arranges itself from its own frame size (see
 * `.reel-slide` in globals.css) so the player's controls are never covered.
 *
 * The build-time snapshot (up to 180 clips) is served first, then the provider
 * API is paged in, 100 clips at a time, as the viewer reaches the end of the feed.
 * Previews and players stay behind the age confirmation; only one clip plays at a
 * time and nothing loads before consent.
 *
 * Any tag, category or featured keyword can be played as a topic of its own. The
 * topic is the `k` parameter of the address and comes from the live search alone.
 */
export default function ReelsFeed({ shortVideos, catalogCategories = [], keywords = [], onShowToast }: Props) {
  const [ageConfirmed] = useAgeConfirmation();
  /** The topic being played in lower case, or "" for every clip. */
  const keyword = cleanKeyword(useSearchParams().get(REELS_KEYWORD_PARAM) ?? "").toLowerCase();
  const feedKey = keyword || "all";
  const [chosenTab, setTab] = useState<FeedTab>("foryou");
  // Saved clips carry no tags, so a topic opened from there plays in "For You".
  const tab = keyword && chosenTab === "saved" ? "foryou" : chosenTab;
  const viewKey = `${tab}:${feedKey}`;
  /** The clip that is playing, and the clip on screen. Stopping clears only the
   *  first, so the keys, the queue and the progress bar keep their place. */
  const [activeId, setActiveId] = useState<string | null>(null);
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [saved, setSaved] = useState<SavedEpornerVideo[]>([]);
  const [failedThumbs, setFailedThumbs] = useState<string[]>([]);
  const stageRef = useRef<HTMLElement>(null);
  const feedRef = useRef<HTMLDivElement>(null);
  const queueRef = useRef<HTMLOListElement>(null);
  const activeIdRef = useRef<string | null>(null);
  const pausedIdRef = useRef<string | null>(null);
  const [remote, setRemote] = useState<Record<string, RemoteFeed>>({});
  const [categorySearch, setCategorySearch] = useState("");
  const [showCategorySheet, setShowCategorySheet] = useState(false);
  const inflightRef = useRef<Set<string>>(new Set());
  const endRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLElement>(null);
  /** The last clip on screen in each tab of each feed, so coming back returns to it. */
  const placesRef = useRef<Map<string, string>>(new Map());

  const remoteEntry = remote[feedKey];
  const remoteLoading = remoteEntry?.status === "loading";

  const scopedReels = useMemo(
    () =>
      mergeReelLists(keyword ? [] : mixForYou(shortVideos), remoteEntry?.reels ?? []).slice(0, SHORT_REEL_MAX_CLIPS),
    [keyword, shortVideos, remoteEntry],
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

  /** What the category list and the chips offer: the featured keywords, the provider's
   *  categories, and any other category seen in results. `count` is how many loaded
   *  clips carry it. */
  const topics = useMemo(() => {
    const items = new Map<string, Topic>();
    const add = (name: string, featured = false) => {
      const label = cleanKeyword(name);
      const key = label.toLowerCase();
      if (label && !items.has(key)) items.set(key, { name: label, key, count: 0, featured });
      return items.get(key);
    };
    for (const name of FEATURED_KEYWORDS) add(name, true);
    for (const option of catalogCategories) add(option.name);
    for (const reel of knownClips) {
      for (const item of reel.categories) {
        const topic = add(item.name);
        if (topic) topic.count += 1;
      }
    }
    // A topic that was opened knows its own size, even when its clips do not name it.
    for (const [key, feed] of Object.entries(remote)) {
      const topic = items.get(key);
      if (topic) topic.count = Math.max(topic.count, feed.reels.length);
    }
    return [...items.values()];
  }, [catalogCategories, knownClips, remote]);

  /** The topic as it is written elsewhere on the page, e.g. "HD Porn 1080p". */
  const topicName = topics.find((item) => item.key === keyword)?.name ?? keyword;

  const reels = useMemo(() => {
    if (tab === "trending") return [...scopedReels].sort((a, b) => b.views - a.views);
    if (tab === "newest") return [...scopedReels].sort((a, b) => b.added.localeCompare(a.added));
    if (tab === "saved") return savedReels;
    return scopedReels;
  }, [tab, scopedReels, savedReels]);

  const hasMore =
    tab !== "saved" &&
    scopedReels.length < SHORT_REEL_MAX_CLIPS &&
    (!remoteEntry ||
      remoteEntry.status === "error" ||
      remoteEntry.page < remoteEntry.totalPages);

  const topicGroups = useMemo(() => {
    const term = squash(categorySearch);
    const visible = topics.filter((item) => !term || squash(item.name).includes(term));
    const others = visible.filter((item) => !item.featured);
    return {
      featured: visible.filter((item) => item.featured),
      withClips: others.filter((item) => item.count > 0).sort(byCount),
      rest: others.filter((item) => item.count === 0).sort(byCount),
      searching: Boolean(term),
    };
  }, [topics, categorySearch]);

  /** Chips for phones: the featured keywords, then every category with clips. A topic
   *  that is neither comes first, so it is always in sight. */
  const chips = useMemo(() => {
    const items = [
      ...topics.filter((item) => item.featured),
      ...topics.filter((item) => !item.featured && item.count > 0).sort(byCount),
    ];
    if (keyword && !items.some((item) => item.key === keyword)) {
      items.unshift({ name: topicName, key: keyword, count: remoteEntry?.reels.length ?? 0, featured: false });
    }
    return items;
  }, [topics, keyword, topicName, remoteEntry]);

  const currentIndex = currentId ? reels.findIndex((reel) => reel.id === currentId) : -1;
  const currentReel = currentIndex >= 0 ? reels[currentIndex] : null;
  const progress = reels.length ? ((currentIndex + 1) / reels.length) * 100 : 0;
  const browseAllHref = keyword ? keywordSearchHref(topicName) : sortPath("latest");

  const backdropSrc =
    ageConfirmed &&
    currentReel?.default_thumb?.src &&
    !failedThumbs.includes(currentReel.default_thumb.src)
      ? currentReel.default_thumb.src
      : "";

  /** The navbar and any flash-event banner vary in height, so measure what sits
   *  above the stage. `offsetTop` ignores the page transition's transform. */
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const main = stage?.closest("main");
    if (!stage || !main) return;
    const fit = () => stage.style.setProperty("--reels-top", `${main.offsetTop}px`);
    fit();
    if (typeof ResizeObserver === "undefined") return;
    let frame = 0;
    const observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    });
    observer.observe(document.body);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
    };
  }, []);

  useEffect(() => {
    try {
      setSaved(getSavedVideos());
    } catch {
      setSaved([]);
    }
  }, []);

  /** Waits for the first clips, because the provider asks for one request at a time. */
  const hasClips = scopedReels.length > 0;
  useEffect(() => {
    if (!hasClips) return;
    void dropRemovedSavedVideos().then((left) => {
      if (!left) return;
      setSaved(left);
      onShowToast("Clips that Eporner removed have left your saved list.");
    });
  }, [hasClips, onShowToast]);

  /** Fetch one provider page for a feed: "all" is also the provider's word for everything. */
  const loadPage = useCallback(async (key: string, page: number) => {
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
        query: key,
        page,
        per_page: SHORT_REEL_PAGE_SIZE,
        order: "most-popular",
        max_duration: SHORT_REEL_MAX_SECONDS,
        // Like the keyword's row on Discover. A tag on a clip may have nothing else.
        lq: FEATURED_KEYWORDS.some((name) => name.toLowerCase() === key) ? 0 : undefined,
        thumbsize: "medium",
        thumbs: "default",
        fields: ["categories"],
      });
      const leftOut = key === "all" ? describesAbuse : unfitToFeature;
      // Mixed page by page: re-mixing the whole feed would push new clips in among
      // the ones already watched and bring watched ones back.
      const incoming = mixForYou(
        normalizeLiveVideos(result.videos.filter((video) => !leftOut(video)))
          .filter((video) => video.length_sec > 0 && video.length_sec <= SHORT_REEL_MAX_SECONDS)
          .map(toShortReel),
      );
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

  /** First page for a topic, or for the main feed when the build has no snapshot. */
  useEffect(() => {
    if (tab === "saved") return;
    if (remoteEntry) return;
    if (scopedReels.length > 0) return;
    void loadPage(feedKey, 1);
  }, [tab, feedKey, remoteEntry, scopedReels.length, loadPage]);

  /** Next provider page for the active feed (called by the end card). */
  const loadMore = useCallback(() => {
    if (tab === "saved") return;
    const entry = remote[feedKey];
    if (entry?.status === "loading") return;
    if (entry && entry.status !== "error" && entry.page >= entry.totalPages) return;
    if (scopedReels.length >= SHORT_REEL_MAX_CLIPS) return;
    void loadPage(feedKey, (entry?.page ?? 0) + 1);
  }, [tab, remote, feedKey, scopedReels.length, loadPage]);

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

  const activate = useCallback(
    (id: string) => {
      activeIdRef.current = id;
      setActiveId(id);
      setCurrentId(id);
      placesRef.current.set(viewKey, id);
    },
    [viewKey],
  );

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
          ratios.set(id, entry.isIntersecting ? entry.intersectionRatio : 0);
        }
        const next = pickActiveReel(ratios, pausedIdRef.current);
        const playing = activeIdRef.current;
        if (next) {
          // A stopped clip may auto-play again once another clip has taken its place.
          pausedIdRef.current = null;
          if (next !== playing) activate(next);
        } else if (playing && (ratios.get(playing) ?? 0) < 0.3) {
          // Nothing took its place (the end card): never leave a clip playing out of sight.
          activeIdRef.current = null;
          setActiveId(null);
        }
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

  /** The queue starts at the next clip, so show its top again after every move. */
  useEffect(() => {
    queueRef.current?.scrollTo({ top: 0 });
  }, [currentId]);

  /** The feed's stops are its clips, then the end card, where the next page loads. */
  const goToIndex = useCallback((index: number) => {
    const container = feedRef.current;
    if (!container) return;
    const stops = container.querySelectorAll<HTMLElement>(":scope > article");
    if (!stops.length) return;
    const target = stops[Math.min(Math.max(index, 0), stops.length - 1)];
    container.scrollTo({ top: target.offsetTop, behavior: scrollMotion() });
  }, []);

  /** The stop on screen, read from the scroll position: on the end card
   *  `currentIndex` still points at the last clip. */
  const stopOnScreen = () => {
    const container = feedRef.current;
    return container ? Math.round(container.scrollTop / container.clientHeight) || 0 : 0;
  };

  const openPlace = useCallback((place: string | undefined) => {
    pausedIdRef.current = null;
    activeIdRef.current = null;
    setActiveId(null);
    setCurrentId(null);
    const feed = feedRef.current;
    const clip = place ? feed?.querySelector<HTMLElement>(`[data-reel-id="${place}"]`) : null;
    feed?.scrollTo({ top: clip?.offsetTop ?? 0 });
  }, []);

  /** Another feed or tab starts at its first clip, or at the one the viewer left it from.
   *  Only once its clips are in place: scroll snapping keeps the clip on screen in view,
   *  so a list sorted anew would otherwise open wherever that clip has moved to. */
  useLayoutEffect(() => {
    openPlace(placesRef.current.get(viewKey));
  }, [viewKey, openPlace]);

  /** Play a topic, or every clip for "". It goes into the address, so Back returns to
   *  the feed before it and the link can be shared; the effect above does the rest. */
  const openTopic = useCallback(
    (name: string) => {
      const next = cleanKeyword(name).toLowerCase();
      // From the keyword list below the feed, bring the clips back into view.
      stageRef.current?.scrollIntoView({ block: "start" });
      if (next === keyword) return;
      if (!next) setTab((current) => (current === "saved" ? "foryou" : current));
      const query = next ? `?${REELS_KEYWORD_PARAM}=${encodeURIComponent(next)}` : "";
      window.history.pushState(null, "", `${window.location.pathname}${query}`);
    },
    [keyword],
  );

  /** Keep the chosen chip in sight, wherever its topic was opened from. */
  useEffect(() => {
    const row = chipsRef.current;
    const chip = row?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (!row || !chip) return;
    row.scrollTo({ left: chip.offsetLeft - (row.clientWidth - chip.clientWidth) / 2, behavior: scrollMotion() });
  }, [keyword, remoteLoading]);

  const selectTab = (next: FeedTab) => {
    if (next === tab) return;
    if (next === "saved" && keyword) openTopic("");
    setTab(next);
  };

  /** The category list and the chips: a topic, or "" for every clip. */
  const selectTopic = (name: string) => {
    if (showCategorySheet) {
      setShowCategorySheet(false);
      setCategorySearch("");
    }
    if (name.toLowerCase() !== keyword) openTopic(name);
    else if (tab === "saved") selectTab("foryou");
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
    const url = siteUrlForPath(legacyVideoPath(reel.id));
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

  const handleKeyDown = (event: Pick<KeyboardEvent, "key" | "target" | "preventDefault">) => {
    const target = event.target as HTMLElement;
    if (target.closest("input, textarea, select, [contenteditable='true']")) return;
    switch (event.key) {
      case "ArrowDown":
      case "PageDown":
        event.preventDefault();
        goToIndex(stopOnScreen() + 1);
        break;
      case "ArrowUp":
      case "PageUp":
        event.preventDefault();
        goToIndex(stopOnScreen() - 1);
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
        // A focused button (Save, Share, Stop) keeps its own space-bar press.
        if (target.closest("button")) break;
        event.preventDefault();
        const onScreen = reels[stopOnScreen()];
        if (!onScreen) break; // the end card
        if (activeId === onScreen.id) stopReel(onScreen.id);
        else play(onScreen);
        break;
      }
      default:
        break;
    }
  };

  /** The keys named in the on-page hint also work before anything has focus, as
   *  long as the feed is what the viewer is looking at. Re-bound on every render
   *  (no dependency list) so it always sees the clip on screen. */
  useEffect(() => {
    if (!ageConfirmed || showCategorySheet) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.target !== document.body || !["ArrowDown", "ArrowUp", " "].includes(event.key)) return;
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      const stage = stageRef.current?.getBoundingClientRect();
      if (!stage || stage.bottom < window.innerHeight / 2) return;
      handleKeyDown(event);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  });

  /** "Up next": the clips after the one on screen. */
  const queued = reels.map((reel, index) => ({ reel, index })).slice(currentIndex + 1, currentIndex + 41);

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
            className={`mt-4 ${CTA}`}
          >
            <span className={CTA_LABEL}>Back to For You</span>
          </button>
        </div>
      );
    }
    if (remoteLoading || (!remoteEntry && scopedReels.length === 0)) {
      return (
        <div role="status" className="w-full max-w-sm px-6 text-center">
          <Loader2 className="mx-auto h-8 w-8 animate-spin text-fuchsia-400" aria-hidden="true" />
          <p className="mt-3 text-sm font-bold text-slate-300">
            {keyword ? `Loading #${topicName} clips…` : "Loading short videos…"}
          </p>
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
              className={CTA}
            >
              <span className={CTA_LABEL}>Try again</span>
            </button>
            {keyword ? (
              <button
                type="button"
                onClick={() => selectTopic("")}
                className="group inline-flex min-h-11 items-center"
              >
                <span className="text-xs font-bold text-white/60 transition group-hover:text-white">Show all reels</span>
              </button>
            ) : (
              <Link href={browseAllHref} className="text-xs font-bold text-white/60 transition hover:text-white">
                Browse all videos →
              </Link>
            )}
          </div>
        </div>
      );
    }
    if (keyword) {
      return (
        <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-slate-900/70 p-6 text-center backdrop-blur">
          <Film className="mx-auto h-10 w-10 text-fuchsia-300" aria-hidden="true" />
          <h3 className="mt-3 text-base font-black text-white">No clips for #{topicName}</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            Nothing of five minutes or less matches it right now.
          </p>
          <div className="mt-4 flex flex-col items-center">
            <button type="button" onClick={() => selectTopic("")} className={CTA}>
              <span className={CTA_LABEL}>Show all reels</span>
            </button>
            <Link
              href={browseAllHref}
              className="mt-1 inline-flex min-h-11 items-center text-xs font-bold text-white/60 transition hover:text-white"
            >
              Search longer videos →
            </Link>
          </div>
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
          className={`mt-4 ${CTA}`}
        >
          <span className={CTA_LABEL}>Browse all videos</span>
        </Link>
      </div>
    );
  })();

  return (
    <div>
      <section
        ref={stageRef}
        id="reels-feed"
        aria-label="VibeReels"
        className="relative -mx-4 -mt-6 flex h-[calc(100dvh-var(--reels-top,122px))] min-h-[260px] scroll-mt-[var(--reels-top,122px)] flex-col overflow-hidden bg-[#05060a] sm:-mx-6 sm:-mt-8 lg:-mx-8 xl:mx-[calc(50%-50vw)]"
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
          className="relative z-30 flex h-12 shrink-0 items-center gap-1 border-b border-white/10 bg-slate-950/80 px-2 backdrop-blur-xl sm:gap-3 sm:px-5 md:h-14 md:px-3 lg:px-4 xl:px-6 reel-land:h-11"
        >
          {/* Phones already show this logo in the navbar right above; sideways the navbar is hidden. */}
          <Link href="/" aria-label="VibePulse home" className="hidden h-11 min-w-11 shrink-0 items-center gap-2 sm:flex reel-land:flex">
            <span className="grid h-8 w-8 place-items-center rounded-xl bg-gradient-to-tr from-fuchsia-500 via-rose-500 to-indigo-500 text-[11px] font-black text-white shadow-lg shadow-fuchsia-500/30">
              VP
            </span>
            <span className="hidden text-sm font-black tracking-tight text-white md:inline reel-land:hidden">VibeReels</span>
            <span className="hidden rounded-full border border-fuchsia-400/40 bg-fuchsia-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-fuchsia-200 md:inline reel-land:hidden">
              18+
            </span>
          </Link>

          <div
            role="tablist"
            aria-label="Reels feeds"
            className="no-scrollbar flex min-w-0 flex-1 items-center overflow-x-auto sm:gap-0.5"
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
                  // Auto margins centre the row but, unlike `justify-center`, keep the
                  // first tab reachable if the row ever has to scroll.
                  className="group flex h-11 flex-auto items-center justify-center sm:flex-none sm:first:ml-auto sm:last:mr-auto"
                >
                  <span
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2 py-1.5 text-[11px] font-black transition min-[360px]:px-2.5 min-[360px]:text-xs sm:px-3.5 ${
                      isCurrent
                        ? "bg-white text-slate-950 shadow-[0_4px_16px_rgba(255,255,255,0.18)]"
                        : "text-white/65 group-hover:bg-white/10 group-hover:text-white"
                    }`}
                  >
                    <Icon className="hidden h-3.5 w-3.5 sm:block reel-land:hidden" aria-hidden="true" />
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
                  </span>
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowCategorySheet(true)}
            aria-label="Browse categories"
            aria-expanded={showCategorySheet}
            className="group grid h-11 w-11 shrink-0 place-items-center md:hidden reel-land:grid"
          >
            <span className="relative grid h-9 w-9 place-items-center rounded-full border border-white/15 bg-white/10 text-white transition group-hover:bg-white/20">
              <LayoutList className="h-4 w-4" aria-hidden="true" />
              {keyword && (
                <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-fuchsia-400 ring-2 ring-slate-950" />
              )}
            </span>
          </button>

          <div className="hidden shrink-0 items-center gap-2 sm:flex">
            <span className="hidden text-[10px] font-black uppercase tracking-wider text-white/50 lg:inline">
              {reels.length}
              {hasMore ? "+" : ""} clips · ≤5 min
            </span>
            <Link href={browseAllHref} className="group flex h-11 items-center">
              <span className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/15 bg-white/10 px-3 text-[11px] font-black text-white transition group-hover:bg-white/20">
                Browse all <ArrowUpRight className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            </Link>
          </div>
        </header>

        {/* Category chips for phones. A short screen gives this row to the clip: the
            drawer button above opens the same list. */}
        {chips.length > 0 && (
          <nav
            ref={chipsRef}
            aria-label="Categories"
            inert={!ageConfirmed}
            className="no-scrollbar relative z-20 flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-white/10 bg-slate-950/70 px-3 backdrop-blur md:hidden reel-short:hidden"
          >
            <button
              type="button"
              aria-pressed={!keyword}
              onClick={() => selectTopic("")}
              className={CHIP_TAP}
            >
              <span className={`${CHIP} font-black ${keyword ? CHIP_OFF : CHIP_ON}`}>All</span>
            </button>
            {chips.map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={keyword === item.key}
                onClick={() => selectTopic(item.name)}
                className={CHIP_TAP}
              >
                <span className={`${CHIP} font-bold ${keyword === item.key ? CHIP_ON : CHIP_OFF}`}>
                  #{item.name}
                  {remote[item.key]?.status === "loading" ? (
                    <Loader2 className="h-3 w-3 animate-spin text-fuchsia-300" aria-hidden="true" />
                  ) : item.count > 0 ? (
                    <span className="text-[10px] font-black tabular-nums opacity-75">{item.count}</span>
                  ) : null}
                </span>
              </button>
            ))}
            {keywordCloud.length > 0 && (
              <a href="#reel-keywords" className={`ml-1 ${CHIP_TAP}`}>
                <span className={`${CHIP} border-fuchsia-400/30 bg-fuchsia-500/15 font-black text-fuchsia-100 group-hover:bg-fuchsia-500/25`}>
                  Keywords
                </span>
              </a>
            )}
            <Link href="/discover/external/category/" className={CHIP_TAP}>
              <span className={`${CHIP} font-bold ${CHIP_OFF}`}>More</span>
            </Link>
          </nav>
        )}

        {/* Stage body: category rail, snapping feed, desktop queue */}
        <div
          inert={!ageConfirmed}
          className="relative z-10 flex min-h-0 flex-1 justify-center md:gap-3 md:p-3 lg:gap-4 lg:p-4 xl:gap-5 xl:px-6 xl:py-5 reel-land:gap-0 reel-land:p-0"
        >
          {topics.length > 0 && (
            <CategoryRail
              className="hidden w-[176px] shrink-0 md:flex lg:w-[168px] xl:w-[204px] reel-land:hidden"
              total={topics.length}
              allCount={allClips.length}
              active={keyword}
              groups={topicGroups}
              isLoading={(key) => remote[key]?.status === "loading"}
              search={categorySearch}
              onSearch={setCategorySearch}
              onSelect={selectTopic}
              keywordHref={keywordCloud.length > 0 ? "#reel-keywords" : undefined}
            />
          )}

          {/* Clip frame: from tablets up it is as wide as a 16:9 player can get in the
              height left over (236px goes to the stage header, padding, counters and
              caption). A short window uses the full width, with the caption at the side. */}
          <div className="relative h-full w-full min-w-0 [container:reel/size] md:max-w-[max(480px,calc((100dvh-var(--reels-top,122px)-236px)*16/9))] reel-short:max-w-none">
            <div
              ref={feedRef}
              tabIndex={0}
              role="region"
              onKeyDown={handleKeyDown}
              aria-label="Reels feed. Arrow keys move between clips, space pauses."
              className="no-scrollbar relative h-full w-full snap-y snap-mandatory overflow-y-auto overscroll-contain bg-black md:rounded-[20px] md:border md:border-white/10 lg:rounded-[28px] lg:shadow-[0_30px_80px_rgba(0,0,0,0.65)] reel-land:rounded-none reel-land:border-0"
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
                    topic={topicName}
                    onTopic={openTopic}
                    onPlay={play}
                    onStop={stopReel}
                    onSave={save}
                    onShare={share}
                    onThumbError={handleThumbError}
                  />
                ))
              )}

              {/* Keyed by length: scroll snapping keeps the element on screen in view, so a
                  card that outlived a page load would stay put with the new clips above it. */}
              {reels.length > 0 && tab !== "saved" && (
                <article key={`end-${reels.length}`} className="relative flex h-full w-full shrink-0 snap-start snap-always flex-col items-center justify-center gap-4 bg-[#08070c] px-8 pb-12 text-center reel-compact:gap-3 reel-compact:pb-4">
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
                      {keyword ? ` in #${topicName}` : " across every category"}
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
                      className={`${CTA} disabled:cursor-progress disabled:opacity-60`}
                    >
                      <span className={CTA_LABEL}>{remoteEntry?.status === "error" ? "Try again" : "Load more clips"}</span>
                    </button>
                  ) : (
                    <Link href={browseAllHref} className={CTA}>
                      <span className={CTA_LABEL}>{keyword ? "Search longer videos" : "Browse the full catalogue"}</span>
                    </Link>
                  )}
                  <div ref={endRef} aria-hidden="true" className="absolute bottom-6 left-1/2 h-2 w-2 -translate-x-1/2" />
                </article>
              )}
            </div>

            {/* Feed progress: shares a boundary with the rounded player frame */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 z-30 h-1 overflow-hidden bg-white/10 md:rounded-b-[20px] lg:rounded-b-[28px] reel-land:rounded-none"
            >
              <div
                className="h-full bg-gradient-to-r from-fuchsia-500 via-rose-500 to-indigo-400 transition-[width] duration-500 ease-out"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>

          <aside className="hidden h-full w-[250px] shrink-0 flex-col lg:flex xl:w-[300px] 2xl:w-[320px] reel-land:hidden">
            <div className="flex items-start justify-between pb-2">
              <div>
                <h2 className="text-[11px] font-black uppercase tracking-[0.16em] text-white/60">Up next</h2>
                <p className="text-[11px] font-semibold text-white/50">
                  {reels.length} clips in {tab === "saved" ? "saved" : "this feed"}
                </p>
              </div>
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => goToIndex(stopOnScreen() - 1)}
                  disabled={currentIndex <= 0}
                  aria-label="Previous clip"
                  className="grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/5 text-white/70 transition enabled:hover:bg-white/15 disabled:opacity-30 pointer-coarse:h-11 pointer-coarse:w-11"
                >
                  <ChevronUp className="h-4 w-4" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => goToIndex(stopOnScreen() + 1)}
                  disabled={reels.length === 0 || (currentIndex >= reels.length - 1 && !hasMore)}
                  aria-label="Next clip"
                  className="grid h-9 w-9 place-items-center rounded-full border border-white/10 bg-white/5 text-white/70 transition enabled:hover:bg-white/15 disabled:opacity-30 pointer-coarse:h-11 pointer-coarse:w-11"
                >
                  <ChevronDown className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            <ol ref={queueRef} aria-label="More clips in this feed" className="custom-scrollbar min-h-0 flex-1 space-y-1 overflow-y-auto pr-1">
              {queued.length === 0 ? (
                <li className="rounded-2xl border border-white/10 bg-white/[0.03] p-4 text-center text-[11px] font-semibold text-white/60">
                  {reels.length === 0
                    ? "Nothing queued yet."
                    : hasMore
                      ? "More clips load after this one."
                      : "This is the last clip in the feed."}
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
                        <span className="relative block aspect-video w-24 shrink-0 overflow-hidden rounded-lg bg-slate-800">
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
                          <span className="absolute bottom-0.5 right-0.5 rounded bg-black/75 px-1 text-[10px] font-bold text-white">
                            {formatDuration(reel)}
                          </span>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="line-clamp-2 text-[12px] font-bold leading-tight text-white/90">
                            {reel.title}
                          </span>
                          <span className="mt-1 block truncate text-[11px] font-semibold text-white/55">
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

            <div className="mt-2 flex items-start gap-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-[11px] leading-relaxed text-white/60">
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
            className="absolute inset-0 z-40 flex md:hidden reel-land:flex"
          >
            <button
              type="button"
              aria-label="Close categories"
              onClick={() => setShowCategorySheet(false)}
              className="absolute inset-0 bg-slate-950/70 backdrop-blur-sm"
            />
            <div className="relative flex h-full w-[320px] max-w-[86%] flex-col border-r border-white/10 bg-slate-950/95 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[12px_0_48px_rgba(0,0,0,0.65)] reel-land:w-[440px]">
              <CategoryRail
                className="min-h-0 flex-1"
                total={topics.length}
                allCount={allClips.length}
                active={keyword}
                groups={topicGroups}
                isLoading={(key) => remote[key]?.status === "loading"}
                search={categorySearch}
                onSearch={setCategorySearch}
                onSelect={selectTopic}
                onClose={() => setShowCategorySheet(false)}
                keywordHref={keywordCloud.length > 0 ? "#reel-keywords" : undefined}
                browseHref={browseAllHref}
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
                use them. Tap one to play its clips.
              </p>
            </div>
            <a
              href="#reels-feed"
              className="inline-flex min-h-9 items-center rounded-full border border-white/15 bg-white/[0.06] px-3 text-[11px] font-black text-white/70 transition hover:border-white/30 hover:text-white pointer-coarse:min-h-11"
            >
              ↑ Back to the feed
            </a>
          </div>

          <ul className="mt-5 flex flex-wrap gap-1.5">
            {keywordCloud.map(({ label, slug, count }) => (
              <li key={`${slug ?? "q"}:${label}`}>
                <TopicLink
                  name={label}
                  onTopic={openTopic}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-bold transition pointer-coarse:px-3 pointer-coarse:py-2 pointer-coarse:text-xs ${
                    slug
                      ? "border-fuchsia-400/30 bg-fuchsia-500/10 text-fuchsia-100 hover:border-fuchsia-300/70 hover:bg-fuchsia-500/20"
                      : "border-white/10 bg-white/[0.05] text-white/70 hover:border-white/25 hover:text-white"
                  }`}
                >
                  #{label}
                  <span className="text-[10px] font-black tabular-nums opacity-75">{count}</span>
                </TopicLink>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
