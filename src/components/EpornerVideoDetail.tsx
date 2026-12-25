"use client";

import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, BadgeCheck, Bookmark, BookmarkCheck, CalendarDays, Clock, ExternalLink, Eye, Film, Fingerprint, Loader2, Play, ShieldAlert, Star } from "lucide-react";
import EpornerVideoCard from "@/components/EpornerVideoCard";
import GlassCard from "@/components/ui/GlassCard";
import { AGE_CONFIRM_EVENT, AGE_KEY } from "@/lib/eporner/constants";
import { getCategoryChipClasses } from "@/lib/eporner/category-colors";
import { epornerPerformerHref } from "@/lib/eporner/performer-catalog";
import { getSavedVideos, toggleSavedVideo } from "@/lib/eporner/saved-videos";
import { EPORNER_TERMS_URL, EpornerError, formatViews, getVideo, searchVideos } from "@/lib/eporner/client";
import type { EpornerPornstarRef, EpornerVideo } from "@/lib/eporner/types";
import { brandedSeoTitle } from "@/lib/seo/metadata";
import { updateLanguageAlternates } from "@/lib/seo/client-metadata";

function performerProfileHref(performer: EpornerPornstarRef): string {
  return epornerPerformerHref(performer);
}

function routeVideoId(value: string | null): string | null {
  return value && /^[A-Za-z0-9]{11}$/.test(value) ? value : null;
}

function routeReturnPath(value: string | null): string | null {
  if (!value) return null;
  try {
    const parsedReturn = new URL(value, window.location.origin);
    const allowedReturnPath = ["/discover/", "/discover/pornstars/"].includes(parsedReturn.pathname)
      || parsedReturn.pathname === "/discover/pornstars/profile"
      || parsedReturn.pathname.startsWith("/discover/pornstars/profile/")
      || parsedReturn.pathname.startsWith("/discover/category/")
      || parsedReturn.pathname.startsWith("/discover/external/category/");
    return parsedReturn.origin === window.location.origin && allowedReturnPath
      ? `${parsedReturn.pathname}${parsedReturn.search}`
      : null;
  } catch {
    return null;
  }
}

function EpornerVideoDetailContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedId = searchParams.get("id");
  const requestedReturn = searchParams.get("from");
  const videoRequest = useRef(0);
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [videoId, setVideoId] = useState<string | null>(null);
  const [returnTo, setReturnTo] = useState<string | null>(null);
  const [video, setVideo] = useState<EpornerVideo | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [relatedVideos, setRelatedVideos] = useState<EpornerVideo[]>([]);
  const [relatedLoading, setRelatedLoading] = useState(false);
  const [savedVideoIds, setSavedVideoIds] = useState<string[]>([]);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAgeConfirmed(window.localStorage.getItem(AGE_KEY) === "1");
      setSavedVideoIds(getSavedVideos().map((saved) => saved.id));
    } catch {
      setAgeConfirmed(false);
    }
  }, []);

  // Keep the selected listing in sync with same-route Play next, related-card,
  // and browser back/forward navigation.
  useEffect(() => {
    const nextId = routeVideoId(requestedId);
    if (nextId !== videoId) videoRequest.current += 1;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setVideoId(nextId);
    setReturnTo(routeReturnPath(requestedReturn));
    if (!nextId) {
      setVideo(null);
      setRelatedVideos([]);
      setRelatedLoading(false);
      setLoading(false);
      setError(null);
    }
  }, [requestedId, requestedReturn, videoId]);

  const loadVideo = useCallback(async (targetId: string) => {
    const requestId = ++videoRequest.current;
    setLoading(true);
    setError(null);
    setRelatedVideos([]);
    setRelatedLoading(false);
    try {
      const result = await getVideo(targetId, { fields: ["categories", "pornstars", "quality"] });
      if (requestId !== videoRequest.current) return;
      if (!result) {
        setError("This video could not be found. It may have been removed from the source site.");
        setVideo(null);
        return;
      }
      setVideo(result);
      const category = result.categories?.[0];
      if (category) {
        setRelatedLoading(true);
        void searchVideos({
          query: category.name,
          order: "most-popular",
          per_page: 9,
          thumbsize: "medium",
          thumbs: "default",
          fields: ["categories", "quality"],
        })
          .then((related) => {
            if (requestId !== videoRequest.current) return;
            setRelatedVideos(related.videos.filter((item) => item.id !== result.id).slice(0, 8));
          })
          .catch(() => {
            if (requestId === videoRequest.current) setRelatedVideos([]);
          })
          .finally(() => {
            if (requestId === videoRequest.current) setRelatedLoading(false);
          });
      } else {
        setRelatedLoading(false);
      }
    } catch (err) {
      if (requestId !== videoRequest.current) return;
      setVideo(null);
      setError(err instanceof EpornerError ? err.message : "Could not load this video right now.");
    } finally {
      if (requestId === videoRequest.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!videoId) return;
    // Fetch public video metadata for search engines; the player itself remains age-gated.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadVideo(videoId);
    return () => { videoRequest.current += 1; };
  }, [loadVideo, videoId]);

  useEffect(() => {
    if (!video) return;
    const canonicalUrl = `${window.location.origin}/discover/video/?id=${encodeURIComponent(video.id)}`;
    const categories = video.categories?.map((category) => category.name) ?? [];
    const description = `${video.title}${categories.length ? ` — ${categories.join(", ")}` : ""}. External adult video; playback is age-gated.`;
    const previousTitle = document.title;
    const descriptionTag = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const previousDescription = descriptionTag?.content;
    const canonicalTag = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const previousCanonical = canonicalTag?.href;
    const ogTitleTag = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
    const previousOgTitle = ogTitleTag?.content;
    const ogDescriptionTag = document.querySelector<HTMLMetaElement>('meta[property="og:description"]');
    const previousOgDescription = ogDescriptionTag?.content;
    const ogUrlTag = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    const previousOgUrl = ogUrlTag?.content;

    document.title = brandedSeoTitle(`${video.title} adult video details and performers (18+)`, "VibePulse", "Adult Video Details and Related Performers | VibePulse");
    const restoreLanguageAlternates = updateLanguageAlternates(canonicalUrl);
    if (descriptionTag) descriptionTag.content = description;
    if (canonicalTag) canonicalTag.href = canonicalUrl;
    if (ogTitleTag) ogTitleTag.content = document.title;
    if (ogDescriptionTag) ogDescriptionTag.content = description;
    if (ogUrlTag) ogUrlTag.content = canonicalUrl;

    // Crawler-facing metadata advertises the real thumbnail; user-visible previews stay age-gated.
    const thumbnail = video.default_thumb?.src || `${window.location.origin}/discover-preview-gated.svg`;
    const structuredData = document.createElement("script");
    structuredData.type = "application/ld+json";
    structuredData.dataset.videoSeo = "true";
    structuredData.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "VideoObject",
      name: video.title,
      description,
      ...(thumbnail ? { thumbnailUrl: [thumbnail] } : {}),
      uploadDate: video.added.slice(0, 10),
      duration: `PT${Math.max(0, Math.floor(video.length_sec))}S`,
      embedUrl: video.embed,
      contentUrl: video.url,
      isFamilyFriendly: false,
      ...(categories.length ? { genre: categories } : {}),
      interactionStatistic: {
        "@type": "InteractionCounter",
        interactionType: { "@type": "WatchAction" },
        userInteractionCount: video.views,
      },
      mainEntityOfPage: canonicalUrl,
    });
    document.head.appendChild(structuredData);

    return () => {
      document.title = previousTitle;
      if (descriptionTag && previousDescription) descriptionTag.content = previousDescription;
      if (canonicalTag && previousCanonical) canonicalTag.href = previousCanonical;
      if (ogTitleTag && previousOgTitle) ogTitleTag.content = previousOgTitle;
      if (ogDescriptionTag && previousOgDescription) ogDescriptionTag.content = previousOgDescription;
      if (ogUrlTag && previousOgUrl) ogUrlTag.content = previousOgUrl;
      restoreLanguageAlternates();
      structuredData.remove();
    };
  }, [video]);

  const saveCurrentVideo = () => {
    if (!video) return;
    setSavedVideoIds(toggleSavedVideo(video).map((saved) => saved.id));
  };

  const toggleRelatedSave = (related: EpornerVideo) => {
    setSavedVideoIds(toggleSavedVideo(related).map((saved) => saved.id));
  };

  const videoDetailHref = (targetId: string) => {
    const from = returnTo ?? (video?.categories?.[0]
      ? `/discover/?q=${encodeURIComponent(video.categories[0].name)}`
      : "/discover/");
    const params = new URLSearchParams({ id: targetId, from });
    return `/discover/video/?${params.toString()}`;
  };

  const playNext = () => {
    const next = relatedVideos[0];
    if (next) router.push(videoDetailHref(next.id));
  };

  const confirmAge = () => {
    try {
      window.localStorage.setItem(AGE_KEY, "1");
    } catch {
      // Continue for this session if browser storage is unavailable.
    }
    setAgeConfirmed(true);
    window.dispatchEvent(new CustomEvent(AGE_CONFIRM_EVENT, { detail: { confirmed: true } }));
  };

  return (
    <div className="w-full space-y-5">
      <nav aria-label="Discover navigation" className="flex flex-wrap items-center justify-between gap-3">
        <Link href={returnTo ?? (video?.categories?.[0] ? `/discover/?q=${encodeURIComponent(video.categories[0].name)}` : "/discover/")} className="inline-flex items-center gap-2 rounded-lg py-2 text-sm font-bold text-slate-400 transition hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
          <ArrowLeft className="h-4 w-4" /> Back to Discover
        </Link>
        <Link href="/discover/pornstars/" className="inline-flex items-center gap-2 rounded-lg border border-indigo-400/20 bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-100 transition hover:border-indigo-400/50 hover:bg-indigo-500/20">Browse performer profiles</Link>
      </nav>
      <h1 className="text-2xl font-black leading-tight text-white sm:text-3xl">{error ? "Video unavailable (18+)" : video?.title ?? "Adult video details (18+)"}</h1>

      {!ageConfirmed && (
        <GlassCard hover={false} className="flex flex-col gap-3 border border-rose-500/20 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />
            <div>
              <p className="text-sm font-extrabold text-rose-100">18+ playback gate</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">Video details and categories are available for search discovery. Confirm your age before loading the embedded player.</p>
            </div>
          </div>
          <button onClick={confirmAge} className="shrink-0 rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-black text-white transition hover:bg-rose-500">I am 18+ — play video</button>
        </GlassCard>
      )}

      {loading ? (
        <GlassCard hover={false} className="flex min-h-72 items-center justify-center p-8">
          <div className="flex items-center gap-3 text-sm font-semibold text-slate-300" role="status">
            <Loader2 className="h-5 w-5 animate-spin text-indigo-400" /> Loading video details…
          </div>
        </GlassCard>
      ) : error ? (
        <GlassCard hover={false} className="border border-rose-500/20 p-8 text-center sm:p-12">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-500/10 text-rose-300"><Film className="h-7 w-7" /></div>
          <h2 className="mt-4 text-xl font-black text-white">Video unavailable</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-slate-400">{videoId ? error : "This video link is missing a valid video ID."}</p>
          {videoId && <button onClick={() => void loadVideo(videoId)} className="mt-5 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-bold text-white transition hover:bg-indigo-500">Try again</button>}
          <div><Link href="/discover/" className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-indigo-300 hover:text-indigo-200"><ArrowLeft className="h-4 w-4" /> Browse videos</Link></div>
        </GlassCard>
      ) : video ? (
        <>
          {video.pornstars && video.pornstars.length > 0 && (
            <nav aria-label="Featured performer profiles" className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-700/80 bg-slate-900/40 px-4 py-3">
              <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">Performers</span>
              {video.pornstars.slice(0, 8).map((performer) => (
                <Link key={performer.id} href={performerProfileHref(performer)} className="rounded-full border border-indigo-400/20 bg-indigo-500/10 px-3 py-1.5 text-xs font-semibold text-indigo-100 transition hover:border-indigo-400/50 hover:bg-indigo-500/20">
                  {performer.name}
                </Link>
              ))}
            </nav>
          )}
          {video.categories && video.categories.length > 0 && (
            <nav aria-label="Video categories" className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-700/80 bg-slate-900/40 px-4 py-3">
              <span className="mr-1 text-[11px] font-bold uppercase tracking-wider text-slate-500">Categories</span>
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
            </nav>
          )}
          <div className="w-full overflow-hidden rounded-3xl border border-indigo-400/15 bg-slate-950 shadow-[0_18px_55px_rgba(2,6,23,0.5)]">
            <div className="relative aspect-video w-full bg-black">
              {ageConfirmed ? (
                <iframe
                  key={video.id}
                  src={video.embed}
                  title={video.title}
                  className="absolute inset-0 h-full w-full"
                  allow="fullscreen; autoplay; encrypted-media; picture-in-picture"
                  allowFullScreen
                />
              ) : (
                <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-slate-950 px-5 text-center">
                  <ShieldAlert className="h-8 w-8 text-rose-300" />
                  <p className="text-sm font-bold text-slate-200">Confirm you are 18+ to load the player.</p>
                  <button onClick={confirmAge} className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-black text-white transition hover:bg-rose-500">I am 18+ — play video</button>
                </div>
              )}
            </div>
          </div>
          {ageConfirmed && relatedVideos[0] && (
            <div className="flex flex-col gap-3 rounded-2xl border border-indigo-400/20 bg-indigo-500/5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-[11px] font-bold uppercase tracking-wider text-indigo-300">Up next{video.categories?.[0] ? ` in ${video.categories[0].name}` : ""}</p>
                <p className="mt-1 line-clamp-1 text-sm font-semibold text-slate-200">{relatedVideos[0].title}</p>
              </div>
              <button
                type="button"
                onClick={playNext}
                aria-label={`Play next: ${relatedVideos[0].title}`}
                className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-xs font-black text-white transition hover:bg-indigo-500 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
              >
                <Play className="h-3.5 w-3.5 fill-current" /> Play next
              </button>
            </div>
          )}
          <section className="space-y-3" aria-label="Video details">
            <div>
              <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">External video · 18+</p>
            </div>

            <div className="flex flex-col gap-3 rounded-2xl border border-slate-700/80 bg-slate-900/55 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs font-semibold text-slate-300">
                <span className="inline-flex items-center gap-1.5"><Eye className="h-4 w-4 text-indigo-300" /> {formatViews(video.views)} views</span>
                <span className="inline-flex items-center gap-1.5"><Star className="h-4 w-4 text-violet-300" /> {video.rate}</span>
                <span className="inline-flex items-center gap-1.5"><Clock className="h-4 w-4 text-indigo-300" /> {video.length_min}</span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {ageConfirmed && (
                  <button onClick={saveCurrentVideo} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-indigo-400/50 hover:text-white">
                    {savedVideoIds.includes(video.id) ? <BookmarkCheck className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
                    {savedVideoIds.includes(video.id) ? "Saved" : "Save for later"}
                  </button>
                )}
                <a href={video.url} target="_blank" rel="noreferrer" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-indigo-400/20 bg-indigo-500/10 px-3.5 py-2 text-xs font-bold text-indigo-200 transition hover:border-indigo-300/50 hover:bg-indigo-500/20 hover:text-white">
                  Open on Eporner <ExternalLink className="h-3.5 w-3.5" />
                </a>
              </div>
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

              {video.pornstars && video.pornstars.length > 0 && (
                <div className="mt-4 space-y-3 border-t border-slate-800 pt-3">
                  <div>
                    <h3 className="mb-2 text-[11px] font-bold uppercase tracking-wider text-slate-500">Performers</h3>
                    <div className="flex flex-wrap gap-2">
                      {video.pornstars.map((person) => (
                        <span key={person.id} className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300">{person.name}</span>
                      ))}
                    </div>
                  </div>
                </div>
              )}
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
                <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
                  {relatedVideos.map((related) => (
                    <EpornerVideoCard
                      key={related.id}
                      video={related}
                      href={videoDetailHref(related.id)}
                      ageConfirmed={ageConfirmed}
                      saved={savedVideoIds.includes(related.id)}
                      onToggleSave={toggleRelatedSave}
                    />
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

export default function EpornerVideoDetail() {
  return (
    <Suspense
      fallback={(
        <div className="flex min-h-72 items-center justify-center gap-3 text-sm font-semibold text-slate-300" role="status">
          <Loader2 className="h-5 w-5 animate-spin text-indigo-400" /> Loading video details…
        </div>
      )}
    >
      <EpornerVideoDetailContent />
    </Suspense>
  );
}
