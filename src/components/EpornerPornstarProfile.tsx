"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ExternalLink, Images, Loader2, UserRound } from "lucide-react";
import EpornerPerformerGallery from "@/components/EpornerPerformerGallery";
import EpornerVideoCard from "@/components/EpornerVideoCard";
import { AgeConfirmationPrompt, AgeGatedImage, useAgeConfirmation } from "@/components/discover/AgeGatedMedia";
import { EpornerError, getVideo, listPornstars, searchVideos } from "@/lib/eporner/client";
import { getSavedVideos, toggleSavedVideo } from "@/lib/eporner/saved-videos";
import { buildPerformerGallery, loadGalleryFrames, matchesPerformer, type PerformerFrame } from "@/lib/eporner/performer-media";
import { epornerPerformerHref } from "@/lib/eporner/performer-catalog";
import { breadcrumbListJsonLd, getSiteUrl, serializeJsonLd } from "@/lib/seo/jsonld";
import { brandedSeoTitle } from "@/lib/seo/metadata";
import { updateLanguageAlternates } from "@/lib/seo/client-metadata";
import type { EpornerPornstar, EpornerVideo } from "@/lib/eporner/types";

const VIDEOS_PER_PAGE = 24;
type PerformerProfile = Pick<EpornerPornstar, "id" | "name" | "url"> & Partial<Pick<EpornerPornstar, "gender" | "videos" | "photos">>;

function sourceProfileUrl(value: string | null): string {
  if (!value) return "";
  try {
    const url = new URL(value);
    return url.protocol === "https:" && (url.hostname === "eporner.com" || url.hostname.endsWith(".eporner.com")) && url.pathname.startsWith("/pornstar/")
      ? url.toString()
      : "";
  } catch {
    return "";
  }
}

function profileFromQuery(params: URLSearchParams): PerformerProfile | null {
  const id = Number(params.get("id"));
  const name = params.get("name")?.trim() ?? "";
  const genderValue = params.get("gender");
  const videosValue = params.get("videos");
  const photosValue = params.get("photos");
  const url = sourceProfileUrl(params.get("source"));
  if (!Number.isInteger(id) || id <= 0 || !name || !url) return null;
  const gender = genderValue === "female" || genderValue === "male" ? genderValue : undefined;
  const videos = videosValue !== null && Number.isFinite(Number(videosValue)) && Number(videosValue) >= 0 ? Number(videosValue) : undefined;
  const photos = photosValue !== null && Number.isFinite(Number(photosValue)) && Number(photosValue) >= 0 ? Number(photosValue) : undefined;
  return { id, name, url, ...(gender ? { gender } : {}), ...(videos !== undefined ? { videos } : {}), ...(photos !== undefined ? { photos } : {}) };
}

function profileHref(performer: PerformerProfile, directoryPage?: number): string {
  return epornerPerformerHref(performer, directoryPage);
}

function videoHref(videoId: string, from: string): string {
  const params = new URLSearchParams({ id: videoId, from });
  return `/discover/video/?${params.toString()}`;
}

type PerformerProfileProps = {
  initialPerformer?: PerformerProfile | null;
  permanent?: boolean;
};

export default function EpornerPornstarProfile({ initialPerformer = null, permanent = false }: PerformerProfileProps) {
  const [performer, setPerformer] = useState<PerformerProfile | null>(initialPerformer);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [videos, setVideos] = useState<EpornerVideo[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [loadingProfile, setLoadingProfile] = useState(!initialPerformer);
  const [loadingVideos, setLoadingVideos] = useState(Boolean(initialPerformer));
  const [videoError, setVideoError] = useState<string | null>(null);
  const videoRequest = useRef(0);
  const [directoryPage, setDirectoryPage] = useState(1);
  const [frames, setFrames] = useState<PerformerFrame[]>([]);
  const [ageConfirmed] = useAgeConfirmation();
  const [savedVideoIds, setSavedVideoIds] = useState<string[]>([]);

  useEffect(() => {
    try {
      // Saved IDs are browser-only, so read them after hydration.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSavedVideoIds(getSavedVideos().map((saved) => saved.id));
    } catch {
      setSavedVideoIds([]);
    }
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const requestedPage = Number(params.get("page"));
    if (Number.isInteger(requestedPage) && requestedPage > 0) {
      // Restore the directory return page from the profile URL.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDirectoryPage(requestedPage);
    }
    // A permanent route receives its complete record from the checked-in snapshot.
    if (initialPerformer) return;
    const directProfile = profileFromQuery(params);
    if (directProfile) {
      // The directory URL carries the API's performer record, so no extra list lookup is needed.
      setPerformer(directProfile);
      setLoadingProfile(false);
      return;
    }

    const id = Number(params.get("id"));
    if (!Number.isInteger(id) || id <= 0) {
      setProfileError("This performer link is missing a valid profile ID.");
      setLoadingProfile(false);
      return;
    }
    let active = true;
    // The API has no single-performer endpoint; use one bounded directory page for direct ID links.
    void listPornstars({ page: 1, per_page: 1000 })
      .then((result) => {
        if (!active) return;
        const match = result.pornstars.find((person) => person.id === id);
        if (!match) setProfileError("Performer details were not found in the API's first directory page. Open the performer from the directory instead.");
        else setPerformer(match);
      })
      .catch((reason) => {
        if (active) setProfileError(reason instanceof EpornerError ? reason.message : "Could not load this performer.");
      })
      .finally(() => { if (active) setLoadingProfile(false); });
    return () => { active = false; };
  }, [initialPerformer]);

  useEffect(() => {
    // Permanent pages receive their metadata and JSON-LD from the server route.
    if (!performer || permanent) return;
    const siteUrl = getSiteUrl();
    const canonicalUrl = `${siteUrl}/discover/pornstars/profile/?id=${performer.id}`;
    const listedCounts = [
      performer.videos !== undefined ? `${performer.videos.toLocaleString()} videos` : null,
      performer.photos !== undefined ? `${performer.photos.toLocaleString()} photos` : null,
    ].filter(Boolean).join(" and ");
    const description = `${performer.name} performer profile${listedCounts ? `: ${listedCounts} listed by Eporner` : ""}. Video playback and previews are age-gated.`;
    const previousTitle = document.title;
    const descriptionTag = document.querySelector<HTMLMetaElement>('meta[name="description"]');
    const previousDescription = descriptionTag?.content;
    const canonicalTag = document.querySelector<HTMLLinkElement>('link[rel="canonical"]');
    const createdCanonical = !canonicalTag;
    const canonical = canonicalTag ?? document.createElement("link");
    canonical.rel = "canonical";
    const previousCanonical = canonical.href;
    canonical.href = canonicalUrl;
    if (createdCanonical) document.head.appendChild(canonical);
    const ogTitle = document.querySelector<HTMLMetaElement>('meta[property="og:title"]');
    const ogDescription = document.querySelector<HTMLMetaElement>('meta[property="og:description"]');
    const ogUrl = document.querySelector<HTMLMetaElement>('meta[property="og:url"]');
    const previousOgTitle = ogTitle?.content;
    const previousOgDescription = ogDescription?.content;
    const previousOgUrl = ogUrl?.content;
    document.title = brandedSeoTitle(`${performer.name} performer profile and videos (18+)`, "VibePulse", "Performer Profile Pages and Videos (18+) | VibePulse");
    const restoreLanguageAlternates = updateLanguageAlternates(canonicalUrl);
    descriptionTag?.setAttribute("content", description);
    ogTitle?.setAttribute("content", document.title);
    ogDescription?.setAttribute("content", description);
    ogUrl?.setAttribute("content", canonicalUrl);
    const structuredData = document.createElement("script");
    structuredData.type = "application/ld+json";
    structuredData.dataset.performerProfile = "true";
    structuredData.textContent = serializeJsonLd({
      "@context": "https://schema.org",
      "@graph": [
        {
          "@type": "Person",
          name: performer.name,
          gender: performer.gender,
          description,
          url: canonicalUrl,
          sameAs: [performer.url],
        },
        breadcrumbListJsonLd([
          { name: "Home", path: "/" },
          { name: "Discover", path: "/discover/" },
          { name: "Performers", path: "/discover/pornstars/" },
          { name: performer.name, path: `/discover/pornstars/profile/?id=${performer.id}` },
        ]),
      ],
    });
    document.head.appendChild(structuredData);
    return () => {
      document.title = previousTitle;
      if (descriptionTag && previousDescription) descriptionTag.content = previousDescription;
      if (ogTitle && previousOgTitle) ogTitle.content = previousOgTitle;
      if (ogDescription && previousOgDescription) ogDescription.content = previousOgDescription;
      if (ogUrl && previousOgUrl) ogUrl.content = previousOgUrl;
      if (createdCanonical) canonical.remove();
      else if (previousCanonical) canonical.href = previousCanonical;
      restoreLanguageAlternates();
      structuredData.remove();
    };
  }, [performer, permanent]);

  const loadVideos = useCallback(async (targetPage: number, append: boolean) => {
    if (!performer) return;
    const request = ++videoRequest.current;
    setLoadingVideos(true);
    setVideoError(null);
    try {
      const result = await searchVideos({
        query: performer.name,
        page: targetPage,
        per_page: VIDEOS_PER_PAGE,
        order: "most-popular",
        thumbsize: "medium",
        thumbs: "default",
        fields: ["pornstars", "categories", "quality"],
      });
      if (request !== videoRequest.current) return;
      const matchingVideos = result.videos.filter((video) => matchesPerformer(video, performer.id));
      setVideos((current) => append
        ? [...new Map([...current, ...matchingVideos].map((video) => [video.id, video])).values()]
        : matchingVideos);
      setPage(result.page);
      setTotalPages(Math.max(1, result.total_pages));
    } catch (reason) {
      if (request !== videoRequest.current) return;
      setVideoError(reason instanceof EpornerError ? reason.message : "Could not load this performer's videos.");
    } finally {
      if (request === videoRequest.current) setLoadingVideos(false);
    }
  }, [performer]);

  useEffect(() => {
    if (!performer) return;
    // Fetch the performer's catalog videos after profile metadata is available.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    void loadVideos(1, false);
    return () => { videoRequest.current += 1; };
  }, [loadVideos, performer]);

  const loadMore = () => {
    if (!loadingVideos && page < totalPages) void loadVideos(page + 1, true);
  };

  const toggleVideoSave = (video: EpornerVideo) => {
    setSavedVideoIds(toggleSavedVideo(video).map((saved) => saved.id));
  };

  const gallery = useMemo(
    () => buildPerformerGallery(videos, frames, { performerId: performer?.id, limit: 30 }),
    [frames, performer?.id, videos],
  );
  const cover = gallery.find((item) => item.kind === "cover")?.src ?? "";

  // Frame detail requests are also consent-gated. Listing metadata may load
  // earlier, but no remote image is rendered before the visitor confirms 18+.
  useEffect(() => {
    if (!ageConfirmed || !performer || videos.length === 0) return;
    let active = true;
    void loadGalleryFrames(videos, getVideo, { performerId: performer.id })
      .then((found) => { if (active) setFrames(found); })
      .catch(() => {
        // Thumbnails remain usable when sampled frames cannot be fetched.
      });
    return () => { active = false; };
  }, [ageConfirmed, performer, videos]);

  if (loadingProfile) {
    return <div className="mx-auto min-h-64 max-w-6xl space-y-4" role="status"><h1 className="text-2xl font-black text-white">Performer profile</h1><div className="flex items-center justify-center gap-3 text-sm text-slate-300"><Loader2 className="h-5 w-5 animate-spin text-indigo-400" />Loading performer profile…</div></div>;
  }
  if (profileError || !performer) {
    return <main className="mx-auto max-w-3xl space-y-4 rounded-2xl border border-rose-500/20 bg-rose-950/20 p-6 text-sm text-rose-200"><h1 className="text-xl font-black text-white">Performer profile</h1><p>{profileError ?? "Performer profile unavailable."}</p><Link href="/discover/pornstars/" className="inline-flex items-center gap-2 font-bold text-indigo-200 hover:text-white"><ArrowLeft className="h-4 w-4" /> Performer directory</Link></main>;
  }

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <AgeConfirmationPrompt />
      <nav aria-label="Discover navigation" className="flex flex-wrap items-center justify-between gap-3">
        <Link href={`/discover/pornstars/${directoryPage > 1 ? `?page=${directoryPage}` : ""}`} className="inline-flex items-center gap-2 rounded-lg py-2 text-sm font-bold text-slate-400 hover:text-white"><ArrowLeft className="h-4 w-4" /> Back to performers</Link>
        <Link href="/discover/" className="inline-flex items-center gap-2 rounded-lg border border-indigo-400/20 bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-100 transition hover:border-indigo-400/50 hover:bg-indigo-500/20">Explore Discover videos</Link>
      </nav>

      <header className="flex flex-col gap-5 rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-indigo-950/70 via-slate-950 to-slate-950 p-5 sm:flex-row sm:items-center sm:p-7">
        <span className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-3xl border border-indigo-400/25 bg-indigo-500/10 text-indigo-200">
          <AgeGatedImage
            src={cover}
            alt={`${performer.name} — listing thumbnail`}
            className="h-full w-full object-cover"
            fallback={<UserRound className="h-9 w-9" />}
          />
        </span>
        <div className="min-w-0 flex-1">
          <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Eporner performer profile · 18+</p>
          <h1 className="mt-1 break-words text-2xl font-black text-white sm:text-3xl">{performer.name}</h1>
          {performer.gender && <p className="mt-1 text-sm capitalize text-slate-400">{performer.gender} performer</p>}
        </div>
        <a href={performer.url} target="_blank" rel="noreferrer" className="inline-flex w-fit items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-200 transition hover:border-indigo-400/50 hover:text-white">Source details <ExternalLink className="h-3.5 w-3.5" /></a>
      </header>

      <section aria-label="Performer counts" className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/55 p-4"><p className="text-xs font-bold uppercase tracking-wider text-slate-500">Videos listed</p><p className="mt-1 text-2xl font-black text-white">{performer.videos?.toLocaleString() ?? "Not provided"}</p></div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/55 p-4"><p className="text-xs font-bold uppercase tracking-wider text-slate-500">Photos listed</p><p className="mt-1 text-2xl font-black text-white">{performer.photos?.toLocaleString() ?? "Not provided"}</p></div>
        <div className="col-span-2 rounded-2xl border border-slate-800 bg-slate-900/55 p-4 sm:col-span-1"><p className="text-xs font-bold uppercase tracking-wider text-slate-500">Profile ID</p><p className="mt-1 text-2xl font-black text-white">{performer.id.toLocaleString()}</p></div>
      </section>

      <section aria-labelledby="performer-photos" className="rounded-2xl border border-slate-800 bg-slate-900/40 p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <Images className="mt-0.5 h-5 w-5 shrink-0 text-indigo-300" />
          <div>
            <h2 id="performer-photos" className="font-extrabold text-white">Photo gallery</h2>
            <p className="mt-1 text-sm leading-relaxed text-slate-400">
              {performer.photos !== undefined ? `The source index reports ${performer.photos.toLocaleString()} photo sets. ` : ""}
              The API has no photo URLs or gallery endpoint for an official album. This gallery is derived only from exact performer-tagged listing thumbnails and sampled frames; it is not an official performer photo album.
            </p>
          </div>
        </div>
        <div className="mt-4">
          <EpornerPerformerGallery items={gallery} performerName={performer.name} loading={loadingVideos && videos.length === 0} />
        </div>
        <p className="mt-3 text-xs leading-relaxed text-slate-500">Images stay on the provider’s servers and load only after 18+ confirmation. If an image is unavailable, the rest of the gallery remains usable.</p>
      </section>

      <section className="space-y-4" aria-labelledby="performer-videos">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Watch without leaving Discover</p>
            <h2 id="performer-videos" className="mt-1 text-xl font-black text-white sm:text-2xl">Videos featuring {performer.name}</h2>
            <p className="mt-1 text-sm text-slate-400">{performer.videos !== undefined ? `${performer.videos.toLocaleString()} listed by the source` : "Source count unavailable"} · {videos.length.toLocaleString()} loaded here</p>
          </div>
        </div>

        {videoError && <div role="alert" className="rounded-xl border border-rose-500/20 bg-rose-950/20 p-4 text-sm text-rose-200">{videoError}<button onClick={() => void loadVideos(page, videos.length > 0)} className="ml-3 font-bold underline">Retry</button></div>}
        {loadingVideos && videos.length === 0 ? (
          <div className="flex items-center justify-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/50 p-10 text-sm text-slate-300" role="status"><Loader2 className="h-5 w-5 animate-spin text-indigo-400" />Finding videos…</div>
        ) : videos.length > 0 ? (
          <>
            <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
              {videos.map((video) => (
                <EpornerVideoCard
                  key={video.id}
                  video={video}
                  href={videoHref(video.id, profileHref(performer, directoryPage))}
                  ageConfirmed={ageConfirmed}
                  saved={savedVideoIds.includes(video.id)}
                  onToggleSave={toggleVideoSave}
                />
              ))}
            </div>
            {page < totalPages && <div className="text-center"><button onClick={loadMore} disabled={loadingVideos} className="inline-flex items-center gap-2 rounded-xl border border-indigo-400/25 bg-indigo-500/10 px-5 py-3 text-sm font-bold text-indigo-100 disabled:opacity-50">{loadingVideos ? <Loader2 className="h-4 w-4 animate-spin" /> : null}Load more videos</button></div>}
          </>
        ) : !loadingVideos ? (
          <div className="rounded-2xl border border-dashed border-slate-700 p-8 text-center text-sm text-slate-400">No matching video listings were returned for this performer.</div>
        ) : null}
      </section>

      <p className="text-xs leading-relaxed text-slate-500">Performer metadata, counts, video listings, and derived images come from the read-only Eporner API. Video playback and image previews remain subject to the 18+ gate.</p>
    </div>
  );
}
