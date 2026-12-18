"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, BadgeCheck, CalendarDays, Clock, ExternalLink, Eye, Film, Fingerprint, Loader2, Play, ShieldAlert, Star } from "lucide-react";
import GlassCard from "@/components/ui/GlassCard";
import { AGE_KEY } from "@/lib/eporner/constants";
import { getCategoryChipClasses } from "@/lib/eporner/category-colors";
import { EPORNER_TERMS_URL, EpornerError, formatViews, getVideo, searchVideos } from "@/lib/eporner/client";
import type { EpornerVideo } from "@/lib/eporner/types";

export default function EpornerVideoDetail() {
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [video, setVideo] = useState<EpornerVideo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [relatedVideos, setRelatedVideos] = useState<EpornerVideo[]>([]);
  const [relatedLoading, setRelatedLoading] = useState(false);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAgeConfirmed(window.localStorage.getItem(AGE_KEY) === "1");
    } catch {
      setAgeConfirmed(false);
    }

    const requestedId = new URLSearchParams(window.location.search).get("id");
    setVideoId(requestedId && /^[A-Za-z0-9]{11}$/.test(requestedId) ? requestedId : null);
  }, []);

  const loadVideo = useCallback(async () => {
    if (!videoId) return;
    setLoading(true);
    setError(null);
    setRelatedVideos([]);
    setRelatedLoading(false);
    try {
      const result = await getVideo(videoId, { fields: ["categories", "pornstars", "quality"] });
      if (!result) {
        setError("This video could not be found. It may have been removed from the source site.");
        setVideo(null);
        return;
      }
      setVideo(result);
      setRelatedVideos([]);
      const category = result.categories?.[0];
      if (category) {
        setRelatedLoading(true);
        void searchVideos({
          query: category.name,
          order: "most-popular",
          per_page: 9,
          thumbsize: "medium",
          thumbs: "default",
        })
          .then((related) => setRelatedVideos(related.videos.filter((item) => item.id !== result.id).slice(0, 8)))
          .catch(() => setRelatedVideos([]))
          .finally(() => setRelatedLoading(false));
      } else {
        setRelatedLoading(false);
      }
    } catch (err) {
      setVideo(null);
      setError(err instanceof EpornerError ? err.message : "Could not load this video right now.");
    } finally {
      setLoading(false);
    }
  }, [videoId]);

  useEffect(() => {
    if (!ageConfirmed || !videoId) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadVideo();
  }, [ageConfirmed, loadVideo, videoId]);

  const confirmAge = () => {
    try {
      window.localStorage.setItem(AGE_KEY, "1");
    } catch {
      // Continue for this session if browser storage is unavailable.
    }
    setAgeConfirmed(true);
  };

  if (!ageConfirmed) {
    return (
      <div className="mx-auto max-w-2xl py-8 sm:py-12">
        <GlassCard hover={false} className="border border-rose-500/20 p-7 text-center sm:p-10">
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-tr from-rose-600 to-red-500 shadow-lg shadow-rose-950/40">
            <ShieldAlert className="h-8 w-8 text-white" />
          </div>
          <span className="rounded-full border border-rose-500/30 bg-rose-500/10 px-3 py-1 text-xs font-black uppercase tracking-wider text-rose-200">18+ · External content</span>
          <h1 className="mt-5 text-2xl font-black tracking-tight text-white sm:text-3xl">Adults only — please confirm</h1>
          <p className="mt-3 text-sm leading-relaxed text-slate-300 sm:text-base">
            This page contains external adult video content hosted by Eporner. You must be 18 or older, or the age of majority where you live, to continue.
          </p>
          <div className="mt-6 flex flex-col justify-center gap-3 sm:flex-row">
            <button onClick={confirmAge} className="rounded-xl bg-rose-600 px-5 py-3 text-sm font-black text-white transition hover:bg-rose-500">I am 18+ — continue</button>
            <Link href="/discover/" className="rounded-xl border border-slate-700 bg-slate-900 px-5 py-3 text-center text-sm font-bold text-slate-200 transition hover:bg-slate-800">Back to Discover</Link>
          </div>
          <p className="mt-5 text-xs text-slate-500">Your age confirmation is stored only in this browser.</p>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <Link href={video?.categories?.[0] ? `/discover/?q=${encodeURIComponent(video.categories[0].name)}` : "/discover/"} className="inline-flex items-center gap-2 rounded-lg py-2 text-sm font-bold text-slate-400 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
        <ArrowLeft className="h-4 w-4" /> Back to Discover
      </Link>

      {loading ? (
        <GlassCard hover={false} className="flex min-h-72 items-center justify-center p-8">
          <div className="flex items-center gap-3 text-sm font-semibold text-slate-300" role="status">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-400" /> Loading video details…
          </div>
        </GlassCard>
      ) : error ? (
        <GlassCard hover={false} className="border border-rose-500/20 p-8 text-center sm:p-12">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-300"><Film className="h-7 w-7" /></div>
          <h1 className="mt-4 text-xl font-black text-white">Video unavailable</h1>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-slate-400">{videoId ? error : "This video link is missing a valid video ID."}</p>
          {videoId && <button onClick={() => void loadVideo()} className="mt-5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-500">Try again</button>}
          <div><Link href="/discover/" className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-indigo-300 hover:text-indigo-200"><ArrowLeft className="h-4 w-4" /> Browse videos</Link></div>
        </GlassCard>
      ) : video ? (
        <>
          <div className="overflow-hidden rounded-3xl border border-indigo-400/15 bg-slate-950 shadow-[0_18px_55px_rgba(2,6,23,0.5)]">
            <div className="relative aspect-video w-full bg-black">
              <iframe
                src={video.embed}
                title={video.title}
                className="absolute inset-0 h-full w-full"
                allow="fullscreen; autoplay; encrypted-media; picture-in-picture"
                allowFullScreen
              />
            </div>
          </div>
          <section className="space-y-3" aria-label="Video details">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">External video · 18+</p>
              <h1 className="mt-1.5 break-words text-xl font-black leading-tight text-white sm:text-2xl">{video.title}</h1>
            </div>

            <div className="flex flex-col gap-3 rounded-2xl border border-slate-700/80 bg-slate-900/55 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-slate-300">
                <span className="inline-flex items-center gap-1.5"><Eye className="h-4 w-4 text-indigo-300" /> {formatViews(video.views)} views</span>
                <span className="inline-flex items-center gap-1.5"><Star className="h-4 w-4 text-violet-300" /> {video.rate}</span>
                <span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4 text-indigo-300" /> {video.length_min}</span>
              </div>
              <a href={video.url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-indigo-400/20 bg-indigo-500/10 px-3.5 py-2 text-xs font-bold text-indigo-200 transition hover:border-indigo-300/50 hover:bg-indigo-500/20 hover:text-white">
                Open on Eporner <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>

            <div className="rounded-2xl border border-slate-700/80 bg-slate-900/40 p-4 sm:p-5">
              <h2 className="text-sm font-extrabold text-slate-100">Listing information</h2>
              <dl className="mt-3 grid grid-cols-1 gap-3 text-xs sm:grid-cols-3 sm:gap-4">
                <div className="flex min-w-0 items-start gap-2.5">
                  <CalendarDays className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
                  <div className="min-w-0"><dt className="text-slate-500">Added</dt><dd className="mt-0.5 break-words font-medium text-slate-300">{video.added}</dd></div>
                </div>
                <div className="flex min-w-0 items-start gap-2.5">
                  <Fingerprint className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
                  <div className="min-w-0"><dt className="text-slate-500">Video ID</dt><dd className="mt-0.5 break-all font-medium text-slate-300">{video.id}</dd></div>
                </div>
                <div className="flex min-w-0 items-start gap-2.5">
                  <BadgeCheck className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
                  <div className="min-w-0"><dt className="text-slate-500">Quality</dt><dd className="mt-0.5 font-medium text-slate-300">{video.quality ? [video.quality.hd ? "HD" : "SD", video.quality.fps ? `${video.quality.fps} FPS` : ""].filter(Boolean).join(" · ") : "Not provided"}</dd></div>
                </div>
              </dl>

              {(video.categories?.length || video.pornstars?.length) ? (
                <div className="mt-4 space-y-3 border-t border-slate-800 pt-3">
                  {video.categories && video.categories.length > 0 && (
                    <div>
                      <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Categories</h3>
                      <div className="flex flex-wrap items-center gap-2">
                        {video.categories.map((category) => (
                          <Link
                            key={category.id}
                            href={`/discover/?q=${encodeURIComponent(category.name)}`}
                            title={`See more ${category.name} videos`}
                            className={`rounded-full border px-3 py-1.5 text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 ${getCategoryChipClasses(category.id)}`}
                          >
                            {category.name}
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                  {video.pornstars && video.pornstars.length > 0 && <div><h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Performers</h3><div className="flex flex-wrap gap-2">{video.pornstars.map((person) => <span key={person.id} className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300">{person.name}</span>)}</div></div>}
                </div>
              ) : null}
            </div>
          </section>

          {video.categories?.[0] && (
            <section className="space-y-4" aria-labelledby="related-videos-heading">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Keep exploring</p>
                  <h2 id="related-videos-heading" className="mt-1 text-xl font-black text-white sm:text-2xl">
                    More in {video.categories[0].name}
                  </h2>
                  <p className="mt-1 text-sm text-slate-400">Videos from the same category, chosen from the external catalog.</p>
                </div>
                <Link
                  href={`/discover/?q=${encodeURIComponent(video.categories[0].name)}`}
                  className="inline-flex w-fit items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-200 transition hover:border-indigo-400/50 hover:bg-indigo-500/10 hover:text-white"
                >
                  See all {video.categories[0].name} videos <ArrowLeft className="h-3.5 w-3.5 rotate-180" />
                </Link>
              </div>

              {relatedLoading ? (
                <div className="flex items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/50 px-4 py-5 text-sm text-slate-400" role="status">
                  <Loader2 className="h-4 w-4 animate-spin text-indigo-400" /> Finding similar videos…
                </div>
              ) : relatedVideos.length > 0 ? (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
                  {relatedVideos.map((related) => (
                    <Link
                      key={related.id}
                      href={`/discover/video/?id=${encodeURIComponent(related.id)}`}
                      aria-label={`Open video: ${related.title}`}
                      className="group rounded-2xl border border-slate-800 bg-slate-900/55 p-3.5 text-left shadow-md shadow-slate-950/20 transition duration-200 hover:-translate-y-0.5 hover:border-indigo-400/50 hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                    >
                      <div className="relative aspect-video overflow-hidden rounded-xl border border-slate-800 bg-slate-950">
                        {related.default_thumb?.src ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={related.default_thumb.src} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover transition-transform duration-300 group-hover:scale-105" />
                        ) : (
                          <span className="absolute inset-0 flex items-center justify-center text-slate-600"><Film className="h-8 w-8" /></span>
                        )}
                        <span className="absolute inset-0 flex items-center justify-center bg-black/15 transition-colors group-hover:bg-black/40">
                          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/95 text-slate-950 shadow-lg"><Play className="ml-0.5 h-4 w-4 fill-current" /></span>
                        </span>
                        <span className="absolute bottom-2 right-2 rounded-md bg-black/80 px-1.5 py-0.5 text-xs font-bold text-white">{related.length_min}</span>
                      </div>
                      <h3 className="mt-3 line-clamp-2 min-h-[2.75rem] text-base font-extrabold leading-snug text-slate-100 transition-colors group-hover:text-indigo-200 sm:text-lg">{related.title}</h3>
                      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-semibold text-slate-400">
                        <span className="inline-flex items-center gap-1.5"><Eye className="h-3.5 w-3.5 text-slate-500" /> {formatViews(related.views)}</span>
                        <span className="inline-flex items-center gap-1.5"><Star className="h-3.5 w-3.5 text-amber-400" /> {related.rate}</span>
                      </div>
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="rounded-2xl border border-slate-800 bg-slate-900/50 px-4 py-5 text-sm text-slate-400">
                  No additional videos found in this category yet. <Link href={`/discover/?q=${encodeURIComponent(video.categories[0].name)}`} className="font-bold text-indigo-300 hover:text-indigo-200">Browse the category</Link>.
                </p>
              )}
            </section>
          )}
        </>
      ) : null}

      <p className="text-xs leading-relaxed text-slate-500">
        External video hosted by Eporner. VibePulse does not host, upload or moderate this content. Use is subject to Eporner&apos;s{" "}
        <a href={EPORNER_TERMS_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-slate-300">terms of use</a>.
      </p>
    </div>
  );
}
