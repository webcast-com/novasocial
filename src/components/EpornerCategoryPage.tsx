"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, ChevronRight, ExternalLink, Film, Loader2, RefreshCw, ShieldAlert } from "lucide-react";
import EpornerVideoCard from "@/components/EpornerVideoCard";
import GlassCard from "@/components/ui/GlassCard";
import { Skeleton } from "@/components/ui/Skeleton";
import { AgeConfirmationPrompt, useAgeConfirmation } from "@/components/discover/AgeGatedMedia";
import { EPORNER_TERMS_URL, EpornerError, searchVideos } from "@/lib/eporner/client";
import { epornerCategoryPath } from "@/lib/eporner/category-catalog";
import { DISCOVER_RETURN_KEY } from "@/lib/eporner/constants";
import { getSavedVideos, toggleSavedVideo, type SavedEpornerVideo } from "@/lib/eporner/saved-videos";
import type { EpornerCategory, EpornerSearchOrder, EpornerVideo } from "@/lib/eporner/types";

const PER_PAGE = 24;
const ORDERS: Array<{ value: EpornerSearchOrder; label: string }> = [
  { value: "latest", label: "Latest" },
  { value: "most-popular", label: "Most popular" },
  { value: "top-rated", label: "Top rated" },
  { value: "top-weekly", label: "Top this week" },
  { value: "top-monthly", label: "Top this month" },
  { value: "longest", label: "Longest" },
  { value: "shortest", label: "Shortest" },
];

export default function EpornerCategoryPage({ category }: { category: EpornerCategory }) {
  const router = useRouter();
  const [order, setOrder] = useState<EpornerSearchOrder>("latest");
  const [page, setPage] = useState(1);
  const [ageConfirmed] = useAgeConfirmation();
  const [videos, setVideos] = useState<EpornerVideo[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [savedVideos, setSavedVideos] = useState<SavedEpornerVideo[]>([]);
  const requestIdRef = useRef(0);

  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setSavedVideos(getSavedVideos());
    } catch {
      setSavedVideos([]);
    }
  }, []);

  const load = useCallback(async (nextOrder: EpornerSearchOrder, nextPage: number) => {
    const requestId = ++requestIdRef.current;
    setLoading(true);
    setError(null);
    setVideos([]);
    try {
      const result = await searchVideos({
        query: category.name,
        order: nextOrder,
        page: nextPage,
        per_page: PER_PAGE,
        thumbsize: "medium",
        thumbs: "default",
        fields: ["categories", "quality"],
      });
      if (requestId !== requestIdRef.current) return;
      setVideos(result.videos);
      setTotalPages(Math.max(1, result.total_pages));
      setTotalCount(result.total_count);
    } catch (err) {
      if (requestId !== requestIdRef.current) return;
      setError(err instanceof EpornerError ? err.message : "Could not load this external category right now.");
    } finally {
      if (requestId === requestIdRef.current) setLoading(false);
    }
  }, [category.name]);

  useEffect(() => {
    const syncFromUrl = () => {
      const params = new URLSearchParams(window.location.search);
      const requestedOrder = params.get("order");
      const nextOrder = ORDERS.some((item) => item.value === requestedOrder)
        ? requestedOrder as EpornerSearchOrder
        : "latest";
      const parsedPage = Number(params.get("page"));
      const nextPage = Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1;
      setOrder(nextOrder);
      setPage(nextPage);
      void load(nextOrder, nextPage);
    };
    // Read the URL after hydration; media remains behind the age gate.
    syncFromUrl();
    window.addEventListener("popstate", syncFromUrl);
    return () => {
      requestIdRef.current += 1;
      window.removeEventListener("popstate", syncFromUrl);
    };
  }, [load]);

  const pageUrl = (nextOrder: EpornerSearchOrder, nextPage: number) => {
    const params = new URLSearchParams();
    if (nextOrder !== "latest") params.set("order", nextOrder);
    if (nextPage > 1) params.set("page", String(nextPage));
    const query = params.toString();
    return `${epornerCategoryPath(category.slug)}${query ? `?${query}` : ""}`;
  };

  const navigate = (nextOrder: EpornerSearchOrder, nextPage: number) => {
    setOrder(nextOrder);
    setPage(nextPage);
    void load(nextOrder, nextPage);
    router.push(pageUrl(nextOrder, nextPage));
  };

  const videoDetailHref = (videoId: string) => {
    const params = new URLSearchParams({ id: videoId, from: pageUrl(order, page) });
    return `/discover/video/?${params.toString()}`;
  };

  const saveBrowsePosition = () => {
    try {
      window.sessionStorage.setItem(DISCOVER_RETURN_KEY, JSON.stringify({
        href: pageUrl(order, page),
        scrollY: window.scrollY,
      }));
    } catch {
      // Scroll restoration is optional when storage is unavailable.
    }
  };

  const toggleSave = (video: EpornerVideo | SavedEpornerVideo) => {
    setSavedVideos(toggleSavedVideo(video));
  };

  return (
    <main className="mx-auto w-full max-w-6xl space-y-6">
      <nav aria-label="External category navigation" className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/discover/#external-catalog" className="inline-flex items-center gap-2 rounded-lg py-2 text-sm font-bold text-slate-400 transition hover:text-white">
          ← External Discover catalog
        </Link>
        <Link href="/discover/external/category/" className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-300 transition hover:border-indigo-400/50 hover:text-white">
          All category pages
        </Link>
      </nav>

      <header className="rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-indigo-950/70 via-slate-950 to-slate-950 p-5 sm:p-7">
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/25 bg-rose-500/10 px-2.5 py-1 text-xs font-black uppercase tracking-wider text-rose-200">
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" /> 18+ area
          </span>
          <span className="rounded-full border border-slate-700 bg-slate-950/40 px-2.5 py-1 text-xs font-bold text-slate-400">External · Eporner</span>
        </div>
        <h1 className="mt-3 text-2xl font-black text-white sm:text-3xl">{category.name} external videos</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">
          Browse the external {category.name} collection supplied by Eporner. Catalog titles and counts are visible; video previews and playback require age confirmation.
        </p>
        <a href={category.url} target="_blank" rel="noreferrer" className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-indigo-200 underline underline-offset-2 hover:text-indigo-100">
          View source category <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
        </a>
      </header>

      <AgeConfirmationPrompt />

      <section aria-labelledby="category-results-heading" className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Video library</p>
            <h2 id="category-results-heading" className="mt-1 text-xl font-black text-white sm:text-2xl">{category.name} listings</h2>
            {!loading && !error && <p className="mt-1 text-sm text-slate-400">{totalCount.toLocaleString()} external videos · Page {page} of {totalPages.toLocaleString()}</p>}
          </div>
          <label className="flex items-center gap-2 text-xs font-bold text-slate-400">
            Sort
            <select
              value={order}
              onChange={(event) => navigate(event.target.value as EpornerSearchOrder, 1)}
              className="h-10 rounded-xl border border-slate-700 bg-slate-950 px-3 text-sm font-semibold text-slate-200 outline-none focus:border-indigo-400"
              aria-label="Sort category videos"
            >
              {ORDERS.map((item) => <option key={item.value} value={item.value}>{item.label}</option>)}
            </select>
          </label>
        </div>

        {error && (
          <div role="alert">
            <GlassCard hover={false} className="flex flex-col gap-3 border border-rose-500/20 p-4 sm:flex-row sm:items-center sm:justify-between">
              <p className="text-sm font-semibold text-rose-200">{error}</p>
              <button onClick={() => void load(order, page)} className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-bold text-slate-200 transition hover:bg-slate-700">
                <RefreshCw className="h-4 w-4" /> Try again
              </button>
            </GlassCard>
          </div>
        )}

        {loading && videos.length === 0 ? (
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4" aria-label="Loading category videos">
            {Array.from({ length: 8 }).map((_, index) => (
              <div key={index} className="space-y-3">
                <Skeleton className="aspect-video w-full rounded-xl" />
                <Skeleton className="h-3 w-full" />
                <Skeleton className="h-3 w-2/3" />
              </div>
            ))}
          </div>
        ) : !loading && !error && videos.length === 0 ? (
          <GlassCard hover={false} className="border border-slate-800/80 px-6 py-12 text-center">
            <Film className="mx-auto h-8 w-8 text-slate-500" aria-hidden="true" />
            <h3 className="mt-4 text-lg font-extrabold text-white">No listings this time</h3>
            <p className="mx-auto mt-1 max-w-md text-sm text-slate-400">The external API returned no videos for this category. Try another category or check back later.</p>
          </GlassCard>
        ) : videos.length > 0 ? (
          <>
            {loading && <p className="text-xs font-semibold text-indigo-200" role="status"><Loader2 className="mr-2 inline h-3.5 w-3.5 animate-spin" />Refreshing results…</p>}
            <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
              {videos.map((video) => (
                <EpornerVideoCard
                  key={video.id}
                  video={video}
                  href={videoDetailHref(video.id)}
                  ageConfirmed={ageConfirmed}
                  saved={savedVideos.some((saved) => saved.id === video.id)}
                  onToggleSave={toggleSave}
                  onOpen={saveBrowsePosition}
                />
              ))}
            </div>
            <nav aria-label="Category result pages" className="flex items-center justify-between gap-3 pt-2">
              {page > 1 ? (
                <Link href={pageUrl(order, page - 1)} onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  navigate(order, page - 1);
                }} className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-700 bg-slate-800/80 px-4 py-2.5 text-sm font-bold text-slate-200 transition hover:bg-slate-800">
                  <ChevronLeft className="h-4 w-4" /> Previous
                </Link>
              ) : <span className="rounded-2xl border border-slate-800 bg-slate-900/50 px-4 py-2.5 text-sm font-bold text-slate-600">Previous</span>}
              <span className="text-xs font-bold text-slate-500">Page {page} / {totalPages.toLocaleString()}</span>
              {page < totalPages ? (
                <Link href={pageUrl(order, page + 1)} onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                  event.preventDefault();
                  navigate(order, page + 1);
                }} className="inline-flex items-center gap-1.5 rounded-2xl border border-indigo-400/30 bg-indigo-500/10 px-4 py-2.5 text-sm font-bold text-indigo-100 transition hover:bg-indigo-500/20">
                  Next <ChevronRight className="h-4 w-4" />
                </Link>
              ) : <span className="rounded-2xl border border-slate-800 bg-slate-900/50 px-4 py-2.5 text-sm font-bold text-slate-600">Next</span>}
            </nav>
          </>
        ) : null}
      </section>

      <p className="text-xs leading-relaxed text-slate-500">
        External videos are provided by the <a href="https://www.eporner.com/api/v2/" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-slate-400">Eporner API v2</a> and hosted on eporner.com. VibePulse does not host, upload or moderate this content. Use is subject to Eporner&apos;s <a href={EPORNER_TERMS_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-slate-400">terms of use</a>.
      </p>
    </main>
  );
}
