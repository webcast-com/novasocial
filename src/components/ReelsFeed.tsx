"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Bookmark, ExternalLink, Eye, Film, Loader2, Play, Share2, ShieldAlert, X } from "lucide-react";
import { AgeConfirmationPrompt, useAgeConfirmation } from "@/components/discover/AgeGatedMedia";
import { formatVideoCardViews } from "@/components/EpornerVideoCard";
import { AGE_CONFIRM_EVENT, AGE_KEY } from "@/lib/eporner/constants";
import { searchVideos } from "@/lib/eporner/client";
import { normalizeLiveVideos } from "@/lib/eporner/live-catalog";
import { getSavedVideos, toggleSavedVideo } from "@/lib/eporner/saved-videos";
import {
  pickActiveReel,
  SHORT_REEL_MAX_SECONDS,
  toShortReel,
  withAutoplayParam,
  type ShortReel,
} from "@/lib/eporner/short-reels";
import { externalCategoryPath, externalVideoPath, sortPath } from "@/lib/eporner/static-routes";
import { siteUrlForPath } from "@/lib/seo/jsonld";

interface Props {
  shortVideos: ShortReel[];
  onShowToast: (message: string, points?: number, error?: boolean) => void;
}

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

/**
 * Vertical snap player for short (≤5 min) videos from the validated external
 * catalog. The build-time snapshot is served first; when it carries no shorts
 * (fresh checkout, offline build) the browser falls back to a live catalog
 * search. Previews and players stay behind the site-wide age confirmation;
 * only one clip plays at a time and nothing loads before consent.
 */
export default function ReelsFeed({ shortVideos, onShowToast }: Props) {
  const [ageConfirmed] = useAgeConfirmation();
  const [activeId, setActiveId] = useState<string | null>(null);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [failedThumbs, setFailedThumbs] = useState<string[]>([]);
  const listRef = useRef<HTMLDivElement>(null);
  const activeIdRef = useRef<string | null>(null);
  const pausedIdRef = useRef<string | null>(null);
  // One state object for the live fallback: starts in "loading" so the server
  // render already shows the loading slot instead of a misleading empty state.
  const [live, setLive] = useState<{ status: "loading" | "ready" | "error"; reels: ShortReel[]; error: string | null }>({
    status: "loading",
    reels: [],
    error: null,
  });
  const liveRequestRef = useRef(0);

  const reels = shortVideos.length > 0 ? shortVideos : live.reels;

  useEffect(() => {
    try {
      setSavedIds(getSavedVideos().map((video) => video.id));
    } catch {
      setSavedIds([]);
    }
  }, []);

  const loadLive = useCallback(async () => {
    if (shortVideos.length > 0) return;
    const requestId = ++liveRequestRef.current;
    setLive({ status: "loading", reels: [], error: null });
    try {
      const result = await searchVideos({
        query: "all",
        page: 1,
        per_page: 30,
        order: "most-popular",
        max_duration: SHORT_REEL_MAX_SECONDS,
        thumbsize: "medium",
        thumbs: "default",
        fields: ["categories"],
      });
      if (requestId !== liveRequestRef.current) return;
      setLive({
        status: "ready",
        reels: normalizeLiveVideos(result.videos)
          .filter((video) => video.length_sec > 0 && video.length_sec <= SHORT_REEL_MAX_SECONDS)
          .map(toShortReel),
        error: null,
      });
    } catch (cause) {
      if (requestId !== liveRequestRef.current) return;
      setLive((current) => ({
        status: "error",
        reels: current.reels,
        error: cause instanceof Error ? cause.message : "The live catalog could not be loaded.",
      }));
    }
  }, [shortVideos]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadLive(), 0);
    return () => {
      window.clearTimeout(timer);
      liveRequestRef.current += 1;
    };
  }, [loadLive]);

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
    const container = listRef.current;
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

  const play = (reel: ShortReel) => {
    if (!ageConfirmed) confirmAge();
    pausedIdRef.current = null;
    activate(reel.id);
  };

  const save = (reel: ShortReel) => {
    const next = toggleSavedVideo(reel);
    const saved = next.some((video) => video.id === reel.id);
    setSavedIds(next.map((video) => video.id));
    onShowToast(saved ? "Saved to your short videos." : "Removed from saved.");
  };

  const share = async (reel: ShortReel) => {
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
  };

  const browseAllHref = sortPath("latest");

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 rounded-3xl border border-fuchsia-500/25 bg-gradient-to-r from-slate-900 via-fuchsia-950/60 to-slate-900 p-6 sm:flex-row sm:items-center">
        <div>
          <div className="text-xs font-black uppercase tracking-wider text-fuchsia-300">Third-party catalog · short clips (18+)</div>
          <h1 className="mt-2 text-3xl font-black text-white">VibeReels</h1>
          <p className="mt-1 text-sm text-slate-300">
            Short videos from the validated external catalog — every clip is five minutes or under. Confirm your age
            once and clips start playing as you scroll; save, share, or open the full listing.
          </p>
        </div>
        <Link
          href={browseAllHref}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-fuchsia-600 px-5 py-3 text-sm font-black text-white transition hover:bg-fuchsia-500"
        >
          Browse all videos
        </Link>
      </div>

      <AgeConfirmationPrompt />

      {shortVideos.length === 0 && live.status === "loading" && reels.length === 0 ? (
        <p role="status" className="py-16 text-center text-sm font-bold text-slate-400">
          <Loader2 className="mx-auto mb-3 h-8 w-8 animate-spin text-fuchsia-400" aria-hidden="true" />
          Loading short videos…
        </p>
      ) : reels.length === 0 ? (
        live.status === "error" ? (
          <div className="rounded-3xl border border-dashed border-amber-500/30 bg-amber-950/10 p-16 text-center">
            <h3 className="font-black text-white">Could not load short videos</h3>
            <p role="alert" className="mt-1 text-sm text-amber-200">{live.error}</p>
            <p className="mt-2 text-sm text-slate-400">Check your connection and try again, or browse the full catalog.</p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-5">
              <button
                type="button"
                onClick={() => void loadLive()}
                className="text-sm font-black text-fuchsia-300"
              >
                Try again →
              </button>
              <Link href={browseAllHref} className="text-sm font-black text-slate-300 underline-offset-4 hover:underline">
                Browse all videos →
              </Link>
            </div>
          </div>
        ) : (
          <div className="rounded-3xl border border-dashed border-slate-700 p-16 text-center">
            <Film className="mx-auto h-12 w-12 text-fuchsia-400" />
            <h3 className="mt-3 font-black text-white">No short videos yet</h3>
            <p className="mt-1 text-sm text-slate-400">
              The catalog has no clips at or under five minutes right now. Browse the full catalog instead.
            </p>
            <Link href={browseAllHref} className="mt-5 inline-block text-sm font-black text-fuchsia-300">
              Browse all videos →
            </Link>
          </div>
        )
      ) : (
        <>
          <p className="text-center text-xs font-bold uppercase tracking-wider text-slate-400">
            {reels.length} clips · 5 minutes or less
          </p>
          <div
            ref={listRef}
            className="mx-auto max-h-[72vh] max-w-md snap-y snap-mandatory overflow-y-auto rounded-[28px] border border-slate-700 bg-black"
          >
            {reels.map((reel) => {
              const isActive = activeId === reel.id;
              const thumbnail = reel.default_thumb?.src ?? "";
              const showThumbnail = Boolean(ageConfirmed && thumbnail && !failedThumbs.includes(thumbnail));
              const isSaved = savedIds.includes(reel.id);
              const category = reel.categories.find((item) => item.name.trim());
              const categoryHref = category ? externalCategoryPath(category.slug) : "";
              const detailHref = externalVideoPath(reel.id);

              return (
                <article
                  key={reel.id}
                  data-reel-id={reel.id}
                  className="relative aspect-[9/15] snap-start overflow-hidden border-b border-slate-800 bg-black"
                >
                  {isActive ? (
                    <div className="absolute inset-0 flex items-center justify-center bg-black">
                      <iframe
                        src={withAutoplayParam(reel.embed)}
                        title={reel.title}
                        className="aspect-video w-full max-h-full"
                        allow="fullscreen; autoplay; encrypted-media; picture-in-picture"
                        allowFullScreen
                        referrerPolicy="strict-origin-when-cross-origin"
                      />
                      <button
                        type="button"
                        onClick={() => stopReel(reel.id)}
                        aria-label="Stop playback"
                        className="absolute right-3 top-3 z-20 rounded-full bg-black/60 p-2 text-white backdrop-blur transition hover:bg-black/80"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <span
                        aria-hidden="true"
                        className="absolute inset-0 bg-[radial-gradient(circle_at_center,#342a35,#1b1920)]"
                      />
                      {showThumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={thumbnail}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          onError={() => setFailedThumbs((items) => [...items, thumbnail])}
                          className="absolute inset-0 h-full w-full object-cover"
                        />
                      ) : (
                        <span
                          className="absolute inset-0 flex items-center justify-center text-slate-500"
                          aria-label={ageConfirmed ? "Video preview unavailable" : "Video preview hidden until age confirmation"}
                        >
                          <Film className="h-10 w-10" />
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => play(reel)}
                        aria-label={`Play ${reel.title}`}
                        className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 bg-black/10 transition hover:bg-black/25"
                      >
                        <span className="rounded-full bg-black/60 p-4 text-white backdrop-blur-sm">
                          <Play className="h-7 w-7 fill-current" />
                        </span>
                        {!ageConfirmed && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-rose-600 px-2.5 py-1 text-[10px] font-black text-white shadow-md">
                            <ShieldAlert className="h-3 w-3" aria-hidden="true" /> 18+ to play
                          </span>
                        )}
                      </button>

                      <span className="absolute left-3 top-3 z-20 rounded-md bg-black/75 px-2 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
                        {formatDuration(reel)}
                      </span>

                      <div className="pointer-events-none absolute inset-x-0 bottom-0 z-20 bg-gradient-to-t from-black via-black/45 to-transparent p-5 pt-24 pr-16">
                        <div className="flex flex-wrap items-center gap-2">
                          {category && categoryHref ? (
                            <Link
                              href={categoryHref}
                              className="pointer-events-auto rounded-full border border-white/20 bg-black/40 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-sm transition hover:border-fuchsia-400/60"
                            >
                              {category.name}
                            </Link>
                          ) : category ? (
                            <span className="rounded-full border border-white/20 bg-black/40 px-2.5 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
                              {category.name}
                            </span>
                          ) : null}
                          <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-slate-300">
                            <Eye className="h-3 w-3" aria-hidden="true" />
                            {formatVideoCardViews(reel.views)} views
                          </span>
                        </div>
                        <h2 className="mt-2 line-clamp-2 text-lg font-black text-white">{reel.title}</h2>
                      </div>

                      <div className="absolute bottom-5 right-3 z-20 flex flex-col gap-3">
                        <button
                          type="button"
                          onClick={() => save(reel)}
                          aria-pressed={isSaved}
                          aria-label={isSaved ? `Remove ${reel.title} from saved` : `Save ${reel.title}`}
                          className="rounded-full bg-black/50 p-3 text-white backdrop-blur transition hover:bg-black/75"
                        >
                          <Bookmark className={`h-5 w-5 ${isSaved ? "fill-current text-amber-300" : ""}`} />
                        </button>
                        <button
                          type="button"
                          onClick={() => void share(reel)}
                          aria-label={`Share ${reel.title}`}
                          className="rounded-full bg-black/50 p-3 text-white backdrop-blur transition hover:bg-black/75"
                        >
                          <Share2 className="h-5 w-5" />
                        </button>
                        <Link
                          href={detailHref}
                          aria-label={`Open details for ${reel.title}`}
                          className="rounded-full bg-black/50 p-3 text-white backdrop-blur transition hover:bg-black/75"
                        >
                          <ExternalLink className="h-5 w-5" />
                        </Link>
                      </div>
                    </>
                  )}
                </article>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}
