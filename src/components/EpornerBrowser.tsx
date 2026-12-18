"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Search,
  Play,
  Eye,
  Star,
  X,
  Bookmark,
  BookmarkCheck,
  Share2,
  ChevronLeft,
  ChevronRight,
  ShieldAlert,
  RefreshCw,
  Loader2,
  Film,
} from "lucide-react";
import GlassCard from "@/components/ui/GlassCard";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  EPORNER_TERMS_URL,
  EpornerError,
  formatViews,
  listCategories,
  searchVideos,
} from "@/lib/eporner/client";
import { AGE_CONFIRM_EVENT, AGE_KEY, DISCOVER_RETURN_KEY } from "@/lib/eporner/constants";
import { getCategoryChipClasses } from "@/lib/eporner/category-colors";
import { getSavedVideos, toggleSavedVideo, type SavedEpornerVideo } from "@/lib/eporner/saved-videos";
import type { EpornerCategory, EpornerSearchOrder, EpornerVideo } from "@/lib/eporner/types";

const PER_PAGE = 24;
const RESULTS_CACHE_KEY = "vibepulse:eporner:last-results";
const RESULTS_CACHE_MAX_AGE_MS = 30 * 60 * 1000;

interface CachedResults {
  query: string;
  order: EpornerSearchOrder;
  page: number;
  savedAt: number;
  videos: EpornerVideo[];
  totalPages: number;
  totalCount: number;
}

const ORDERS: Array<{ value: EpornerSearchOrder; label: string }> = [
  { value: "latest", label: "Latest" },
  { value: "most-popular", label: "Most popular" },
  { value: "top-rated", label: "Top rated" },
  { value: "top-weekly", label: "Top this week" },
  { value: "top-monthly", label: "Top this month" },
  { value: "longest", label: "Longest" },
  { value: "shortest", label: "Shortest" },
];

export default function EpornerBrowser() {
  const [ageConfirmed, setAgeConfirmed] = useState(false);
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("all");
  const [order, setOrder] = useState<EpornerSearchOrder>("latest");
  const [page, setPage] = useState(1);
  const [videos, setVideos] = useState<EpornerVideo[]>([]);
  const [totalPages, setTotalPages] = useState(1);
  const [totalCount, setTotalCount] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [categories, setCategories] = useState<EpornerCategory[]>([]);
  const [categorySearch, setCategorySearch] = useState("");
  const [showCategoryPicker, setShowCategoryPicker] = useState(false);
  const [savedVideos, setSavedVideos] = useState<SavedEpornerVideo[]>([]);
  const [showSavedVideos, setShowSavedVideos] = useState(false);
  const [copiedCategoryUrl, setCopiedCategoryUrl] = useState(false);
  const requestIdRef = useRef(0);
  const videosRef = useRef<EpornerVideo[]>([]);

  useEffect(() => () => {
    requestIdRef.current += 1;
  }, []);

  // Age gate state is browser-only; read it after mount to avoid hydration mismatch.
  // This effect syncs with an external system (localStorage), which is the
  // intended use of effects — the lint rule is a heuristic false positive here.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAgeConfirmed(window.localStorage.getItem(AGE_KEY) === "1");
      setSavedVideos(getSavedVideos());
    } catch {
      setAgeConfirmed(false);
      setSavedVideos([]);
    }
  }, []);

  useEffect(() => {
    if (!showCategoryPicker) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setShowCategoryPicker(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showCategoryPicker]);

  useEffect(() => {
    if (loading || videos.length === 0) return;
    try {
      const raw = window.sessionStorage.getItem(DISCOVER_RETURN_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as { href?: string; scrollY?: number };
      const currentHref = `${window.location.pathname}${window.location.search}`;
      if (saved.href === currentHref && typeof saved.scrollY === "number") {
        window.requestAnimationFrame(() => window.scrollTo({ top: saved.scrollY, behavior: "auto" }));
        window.sessionStorage.removeItem(DISCOVER_RETURN_KEY);
      }
    } catch {
      try {
        window.sessionStorage.removeItem(DISCOVER_RETURN_KEY);
      } catch {
        // Storage may be disabled; scroll restoration is optional.
      }
    }
  }, [loading, videos.length]);

  const confirmAge = () => {
    try {
      window.localStorage.setItem(AGE_KEY, "1");
    } catch {
      /* private mode — still show the browser for this session */
    }
    setAgeConfirmed(true);
    window.dispatchEvent(new Event(AGE_CONFIRM_EVENT));
  };

  const load = useCallback(
    async (nextQuery: string, nextOrder: EpornerSearchOrder, nextPage: number, append = false) => {
      const normalizedQuery = nextQuery || "all";
      const requestId = ++requestIdRef.current;
      setLoading(true);
      setError(null);

      // Restore the last successful results for this exact view before trying
      // the network. Session storage is only touched after the age gate.
      let preserveCachedPages = false;
      try {
        const rawCache = window.sessionStorage.getItem(RESULTS_CACHE_KEY);
        if (rawCache) {
          const cached = JSON.parse(rawCache) as CachedResults;
          const cacheAge = Date.now() - cached.savedAt;
          if (
            cached.query === normalizedQuery &&
            cached.order === nextOrder &&
            cached.page === nextPage &&
            cacheAge >= 0 &&
            cacheAge < RESULTS_CACHE_MAX_AGE_MS &&
            Array.isArray(cached.videos)
          ) {
            preserveCachedPages = cached.page === nextPage && cached.videos.length > PER_PAGE;
            videosRef.current = cached.videos;
            setVideos(cached.videos);
            setTotalPages(cached.totalPages);
            setTotalCount(cached.totalCount);
            setPage(cached.page);
          }
        }
      } catch {
        // Session storage can be unavailable or contain stale/corrupt data.
      }

      try {
        const result = await searchVideos({
          query: normalizedQuery,
          order: nextOrder,
          page: nextPage,
          per_page: PER_PAGE,
          thumbsize: "medium",
          thumbs: "default",
        });
        if (requestId !== requestIdRef.current) return;
        const nextVideos = append || preserveCachedPages
          ? [...new Map([...videosRef.current, ...result.videos].map((video) => [video.id, video])).values()]
          : result.videos;
        videosRef.current = nextVideos;
        setVideos(nextVideos);
        setTotalPages(Math.max(1, result.total_pages));
        setTotalCount(result.total_count);
        setPage(result.page);
        try {
          const cache: CachedResults = {
            query: normalizedQuery,
            order: nextOrder,
            page: result.page,
            savedAt: Date.now(),
            videos: nextVideos,
            totalPages: Math.max(1, result.total_pages),
            totalCount: result.total_count,
          };
          window.sessionStorage.setItem(RESULTS_CACHE_KEY, JSON.stringify(cache));
        } catch {
          // Private browsing or storage quota: keep the in-memory result only.
        }
      } catch (err) {
        if (requestId !== requestIdRef.current) return;
        // Keep the last good results visible if a refresh fails.
        setError(
          err instanceof EpornerError
            ? err.message
            : "Something went wrong while loading external videos."
        );
      } finally {
        if (requestId === requestIdRef.current) setLoading(false);
      }
    },
    []
  );

  // Load catalog metadata for users and crawlers, even before playback consent.
  // A `?q=` URL opens the listing directly in that category.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const nextQuery = params.get("q")?.trim() || "all";
    const requestedOrder = params.get("order");
    const nextOrder = ORDERS.some((item) => item.value === requestedOrder)
      ? (requestedOrder as EpornerSearchOrder)
      : "latest";
    const requestedPage = Number(params.get("page"));
    const nextPage = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;

    // The URL is the external source being synced into this browser view.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuery(nextQuery === "all" ? "" : nextQuery);
    setSubmittedQuery(nextQuery);
    setOrder(nextOrder);
    void load(nextQuery, nextOrder, nextPage);
    listCategories()
      .then((list) => setCategories(list.categories))
      .catch(() => setCategories([]));
  }, [load]);

  useEffect(() => {
    const category = submittedQuery === "all" ? "" : submittedQuery;
    const title = category ? `${category} external videos (18+) | VibePulse Discover` : "Discover videos (18+) | VibePulse";
    const description = category
      ? `Browse ${totalCount ? totalCount.toLocaleString() + " " : ""}external catalog listings in ${category}. Playback requires age confirmation.`
      : "Browse site-curated video pages and categories. Previews and playback are age-gated; external listings are separate.";
    const canonicalParams = new URLSearchParams();
    if (category) canonicalParams.set("q", category);
    if (order !== "latest") canonicalParams.set("order", order);
    if (page > 1) canonicalParams.set("page", String(page));
    const canonicalQuery = canonicalParams.toString();
    const canonicalUrl = `${window.location.origin}/discover/${canonicalQuery ? `?${canonicalQuery}` : ""}`;

    const pageTitle = page > 1 ? `${title} — Page ${page}` : title;
    document.title = pageTitle;
    document.querySelector('meta[name="description"]')?.setAttribute("content", description);
    document.querySelector('link[rel="canonical"]')?.setAttribute("href", canonicalUrl);
    document.querySelector('meta[property="og:title"]')?.setAttribute("content", pageTitle);
    document.querySelector('meta[property="og:description"]')?.setAttribute("content", description);
  }, [submittedQuery, totalCount, order, page]);

  useEffect(() => {
    if (videos.length === 0) return;
    const script = document.createElement("script");
    script.type = "application/ld+json";
    script.dataset.discoverCatalog = "true";
    script.textContent = JSON.stringify({
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: submittedQuery === "all" ? "Discover external videos" : `${submittedQuery} videos`,
      itemListElement: videos.map((video, index) => ({
        "@type": "ListItem",
        position: index + 1,
        url: `${window.location.origin}/discover/video/?id=${encodeURIComponent(video.id)}`,
        name: video.title,
      })),
    });
    document.head.appendChild(script);
    return () => script.remove();
  }, [videos, submittedQuery]);

  const syncBrowseUrl = (nextQuery: string, nextOrder: EpornerSearchOrder, nextPage: number) => {
    const params = new URLSearchParams();
    if (nextQuery !== "all") params.set("q", nextQuery);
    if (nextOrder !== "latest") params.set("order", nextOrder);
    if (nextPage > 1) params.set("page", String(nextPage));
    const search = params.toString();
    window.history.replaceState(null, "", `/discover/${search ? `?${search}` : ""}`);
  };

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const next = query.trim() || "all";
    setSubmittedQuery(next);
    syncBrowseUrl(next, order, 1);
    void load(next, order, 1);
  };

  const changeOrder = (next: EpornerSearchOrder) => {
    setOrder(next);
    syncBrowseUrl(submittedQuery, next, 1);
    void load(submittedQuery, next, 1);
  };

  const changePage = (next: number, append = false) => {
    const clamped = Math.min(Math.max(1, next), totalPages);
    syncBrowseUrl(submittedQuery, order, clamped);
    void load(submittedQuery, order, clamped, append);
  };

  const saveBrowsePosition = () => {
    try {
      window.sessionStorage.setItem(
        DISCOVER_RETURN_KEY,
        JSON.stringify({ href: `${window.location.pathname}${window.location.search}`, scrollY: window.scrollY })
      );
    } catch {
      // Scroll restoration is optional when session storage is disabled.
    }
  };

  const videoDetailHref = (videoId: string) => {
    const params = new URLSearchParams({ id: videoId });
    params.set("from", `${window.location.pathname}${window.location.search}`);
    return `/discover/video/?${params.toString()}`;
  };

  const toggleSave = (video: EpornerVideo | SavedEpornerVideo) => {
    setSavedVideos(toggleSavedVideo(video));
  };

  const copyCategoryUrl = async () => {
    try {
      const params = new URLSearchParams({ q: submittedQuery });
      if (order !== "latest") params.set("order", order);
      const href = `${window.location.origin}/discover/?${params.toString()}`;
      await navigator.clipboard.writeText(href);
      setCopiedCategoryUrl(true);
      window.setTimeout(() => setCopiedCategoryUrl(false), 1800);
    } catch {
      setCopiedCategoryUrl(false);
    }
  };

  const pageHref = (targetPage: number) => {
    const params = new URLSearchParams();
    if (submittedQuery !== "all") params.set("q", submittedQuery);
    if (order !== "latest") params.set("order", order);
    params.set("page", String(targetPage));
    return `/discover/?${params.toString()}`;
  };

  const categoryHref = (categoryName: string) => {
    const params = new URLSearchParams({ q: categoryName });
    if (order !== "latest") params.set("order", order);
    return `/discover/?${params.toString()}`;
  };

  const pickCategory = (category: EpornerCategory) => {
    setQuery(category.name);
    setSubmittedQuery(category.name);
    setShowCategoryPicker(false);
    setCategorySearch("");
    syncBrowseUrl(category.name, order, 1);
    void load(category.name, order, 1);
  };

  return (
    <div className="space-y-6">
      {!ageConfirmed && (
        <GlassCard hover={false} className="flex flex-col gap-4 border border-rose-500/20 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-300" />
            <div>
              <p className="text-sm font-extrabold text-rose-100">18+ playback gate</p>
              <p className="mt-1 text-xs leading-relaxed text-slate-400">Catalog titles and categories are visible for search discovery. Video thumbnails and playback stay hidden until you confirm you are 18 or older.</p>
            </div>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row">
            <button onClick={confirmAge} className="rounded-xl bg-rose-600 px-4 py-2.5 text-xs font-black text-white transition hover:bg-rose-500">I am 18+ — show video previews</button>
            <Link href="/" className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-center text-xs font-bold text-slate-300 transition hover:bg-slate-800">Leave Discover</Link>
          </div>
        </GlassCard>
      )}
      {/* Discover masthead */}
      <section className="relative isolate overflow-hidden rounded-3xl border border-indigo-400/15 bg-gradient-to-br from-slate-900 via-indigo-950/70 to-slate-950 p-6 shadow-[0_18px_55px_rgba(2,6,23,0.45)] sm:p-8">
        <div aria-hidden="true" className="pointer-events-none absolute -right-16 -top-24 h-72 w-72 rounded-full bg-indigo-500/15 blur-3xl" />
        <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 left-1/3 h-56 w-56 rounded-full bg-fuchsia-500/10 blur-3xl" />
        <div className="relative flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
          <div className="max-w-3xl">
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/25 bg-rose-500/10 px-2.5 py-1 text-xs font-black uppercase tracking-wider text-rose-200">
                <ShieldAlert className="h-3.5 w-3.5" /> 18+ area
              </span>
              <span className="rounded-full border border-slate-700 bg-slate-950/40 px-2.5 py-1 text-xs font-bold text-slate-400">
                External · Eporner
              </span>
            </div>
            <h2 className="text-3xl font-black tracking-tight text-white sm:text-4xl">Discover</h2>
            <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-slate-300 sm:text-base">
              Browse and search videos hosted by Eporner. This external catalog stays separate from member posts, Reels, chat and VibePulse storage.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2 self-start sm:self-auto">
            <button
              onClick={() => setShowSavedVideos((open) => !open)}
              aria-expanded={showSavedVideos}
              aria-controls="saved-videos-panel"
              className="inline-flex items-center gap-2 rounded-xl border border-indigo-400/25 bg-indigo-500/10 px-3.5 py-2.5 text-sm font-bold text-indigo-100 transition hover:border-indigo-300/50 hover:bg-indigo-500/20"
            >
              <Bookmark className="h-4 w-4" /> Saved for later <span className="rounded-full bg-slate-950/60 px-2 py-0.5 text-xs">{savedVideos.length}</span>
            </button>
            <button
              onClick={() => {
                try {
                  window.localStorage.removeItem(AGE_KEY);
                } catch {
                  /* ignore */
                }
                setAgeConfirmed(false);
                window.dispatchEvent(new Event(AGE_CONFIRM_EVENT));
              }}
              className="inline-flex items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-950/50 px-3.5 py-2.5 text-sm font-bold text-slate-300 transition hover:border-slate-500 hover:bg-slate-900 hover:text-white"
            >
              <X className="h-4 w-4" /> Leave 18+ area
            </button>
          </div>
        </div>
      </section>

      {showSavedVideos && (
        <div id="saved-videos-panel">
        <GlassCard hover={false} className="border border-indigo-400/20 p-4 sm:p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div>
              <h3 className="text-lg font-black text-white">Saved for later</h3>
              <p className="mt-0.5 text-xs text-slate-400">Private to this browser; saved items are stored on this device only.</p>
            </div>
            <button onClick={() => setShowSavedVideos(false)} aria-label="Close saved videos" className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:text-white"><X className="h-4 w-4" /></button>
          </div>
          {savedVideos.length === 0 ? (
            <p className="rounded-xl border border-dashed border-slate-700 px-4 py-6 text-center text-sm text-slate-400">No saved videos yet. Use the bookmark button on a video card to save one.</p>
          ) : (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {savedVideos.map((video) => (
                <div key={video.id} className="flex min-w-0 items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/50 p-2.5">
                  {ageConfirmed && video.default_thumb?.src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={video.default_thumb.src} alt="" loading="lazy" className="h-14 w-20 shrink-0 rounded-lg object-cover" />
                  ) : <span className="flex h-14 w-20 shrink-0 items-center justify-center rounded-lg bg-slate-900 text-slate-600"><Film className="h-5 w-5" /></span>}
                  <div className="min-w-0 flex-1">
                    <Link href={videoDetailHref(video.id)} onClick={saveBrowsePosition} className="line-clamp-2 text-sm font-bold text-slate-200 hover:text-indigo-200">{video.title}</Link>
                    <span className="mt-1 block text-[11px] text-slate-500">{formatViews(video.views)} views · {video.length_min}</span>
                  </div>
                  <button onClick={() => toggleSave(video)} aria-label={`Remove ${video.title} from saved videos`} className="rounded-lg p-2 text-slate-500 transition hover:bg-rose-500/10 hover:text-rose-300"><X className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          )}
        </GlassCard>
        </div>
      )}

      {/* Search and browse controls */}
      <GlassCard hover={false} className="border border-slate-800/80 p-4 sm:p-5">
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h3 className="text-base font-extrabold text-white sm:text-lg">Find something to watch</h3>
            <p className="mt-0.5 text-xs text-slate-400 sm:text-sm">Search the external catalog or browse by category.</p>
          </div>
        </div>
        <form onSubmit={submitSearch} className="grid gap-2.5 sm:grid-cols-[minmax(0,1fr)_190px_auto]">
          <label className="relative block min-w-0">
            <span className="sr-only">Search external videos</span>
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Try a title or keyword…"
              className="h-12 w-full rounded-xl border border-slate-700 bg-slate-950/75 pl-11 pr-4 text-slate-100 outline-none transition placeholder:text-slate-500 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20"
            />
          </label>
          <label className="relative block">
            <span className="sr-only">Sort results</span>
            <select
              value={order}
              onChange={(event) => changeOrder(event.target.value as EpornerSearchOrder)}
              className="h-12 w-full appearance-none rounded-xl border border-slate-700 bg-slate-950/75 px-4 pr-10 text-sm font-semibold text-slate-200 outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20"
              aria-label="Sort order"
            >
              {ORDERS.map((item) => (
                <option key={item.value} value={item.value}>
                  {item.label}
                </option>
              ))}
            </select>
            <ChevronRight className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 rotate-90 text-slate-500" />
          </label>
          <button
            type="submit"
            disabled={loading}
            className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-indigo-500 px-5 text-sm font-black text-white shadow-lg shadow-indigo-950/40 transition hover:bg-indigo-400 disabled:cursor-wait disabled:opacity-60"
          >
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Search className="h-4 w-4" />}
            Search
          </button>
        </form>

        {categories.length > 0 && (
          <div className="mt-4 border-t border-slate-800/80 pt-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Quick categories</span>
              <button onClick={() => setShowCategoryPicker(true)} className="rounded-lg px-2.5 py-1.5 text-xs font-bold text-indigo-300 transition hover:bg-indigo-500/10 hover:text-indigo-100">
                All categories ({categories.length})
              </button>
            </div>
            <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
              {categories.slice(0, 12).map((category) => (
                <Link
                  key={category.id}
                  href={categoryHref(category.name)}
                  onClick={() => pickCategory(category)}
                  aria-current={submittedQuery === category.name ? "page" : undefined}
                  className={`shrink-0 snap-start rounded-full border px-3 py-1.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 ${getCategoryChipClasses(
                    category.id,
                    submittedQuery === category.name
                  )}`}
                >
                  {category.name}
                </Link>
              ))}
            </div>
          </div>
        )}
      </GlassCard>

      {showCategoryPicker && (
        <div className="fixed inset-0 z-[100] overflow-y-auto bg-black/75 p-4 backdrop-blur-sm" onMouseDown={(event) => { if (event.target === event.currentTarget) setShowCategoryPicker(false); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="category-picker-title" className="mx-auto mt-[5vh] max-h-[85vh] w-full max-w-3xl overflow-hidden rounded-3xl border border-indigo-400/25 bg-slate-950 shadow-2xl shadow-black/60">
            <div className="flex items-start justify-between gap-4 border-b border-slate-800 p-4 sm:p-5">
              <div>
                <h3 id="category-picker-title" className="text-xl font-black text-white">Browse categories</h3>
                <p className="mt-1 text-xs text-slate-400">Search {categories.length} categories and jump straight to their videos.</p>
              </div>
              <button onClick={() => setShowCategoryPicker(false)} aria-label="Close category picker" className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-300 hover:text-white"><X className="h-4 w-4" /></button>
            </div>
            <div className="p-4 sm:p-5">
              <label className="relative block">
                <span className="sr-only">Filter categories</span>
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                <input autoFocus value={categorySearch} onChange={(event) => setCategorySearch(event.target.value)} placeholder="Type a category name…" className="h-11 w-full rounded-xl border border-slate-700 bg-slate-900 pl-10 pr-4 text-sm text-white outline-none placeholder:text-slate-500 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/20" />
              </label>
              <div className="mt-4 max-h-[55vh] overflow-y-auto pr-1">
                {categories.filter((category) => category.name.toLowerCase().includes(categorySearch.trim().toLowerCase())).length > 0 ? (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4">
                    {categories.filter((category) => category.name.toLowerCase().includes(categorySearch.trim().toLowerCase())).map((category) => (
                      <Link key={category.id} href={categoryHref(category.name)} onClick={() => pickCategory(category)} className={`rounded-full border px-3 py-2 text-center text-xs font-semibold transition focus-visible:outline-none focus-visible:ring-2 ${getCategoryChipClasses(category.id, submittedQuery === category.name)}`}>
                        {category.name}
                      </Link>
                    ))}
                  </div>
                ) : (
                  <p className="rounded-xl border border-dashed border-slate-800 p-8 text-center text-sm text-slate-400">No categories match “{categorySearch}”.</p>
                )}
              </div>
            </div>
          </section>
        </div>
      )}

      {/* Results */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Video library</p>
          <h3 className="mt-1 text-xl font-black text-white sm:text-2xl">
            {submittedQuery === "all" ? "Browse videos" : `${submittedQuery} videos`}
          </h3>
          {submittedQuery !== "all" && <p className="mt-1 text-sm text-slate-400">Browse Eporner&apos;s external {submittedQuery} collection. Catalog titles and counts are visible; video previews and playback require 18+ confirmation.</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!error && !loading && videos.length > 0 && (
            <p className="text-sm font-medium text-slate-400">
              <span className="font-bold text-slate-200">{totalCount.toLocaleString()}</span> videos
              <span className="mx-2 text-slate-700">·</span>Page {page} of {totalPages.toLocaleString()}
            </p>
          )}
          {submittedQuery !== "all" && (
            <button onClick={() => void copyCategoryUrl()} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-300 transition hover:border-indigo-400/50 hover:text-indigo-200">
              <Share2 className="h-3.5 w-3.5" /> {copiedCategoryUrl ? "Copied link" : "Share category"}
            </button>
          )}
        </div>
      </div>
      {error && (
        <div role="alert">
          <GlassCard hover={false} className="flex flex-col gap-3 border border-rose-500/20 p-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-rose-200">{error}</p>
            {videos.length > 0 && <p className="mt-1 text-xs text-slate-400">Your last loaded videos are still shown below.</p>}
          </div>
          <button
            onClick={() => void load(submittedQuery, order, page)}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-xl border border-slate-700 bg-slate-800 px-4 py-2.5 text-sm font-bold text-slate-200 transition hover:bg-slate-700"
          >
            <RefreshCw className="h-4 w-4" /> Try again
          </button>
          </GlassCard>
        </div>
      )}
      {loading && videos.length === 0 ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/55 p-2.5 sm:p-3.5">
              <Skeleton className="w-full aspect-video rounded-2xl" />
              <Skeleton className="w-full h-4" />
              <Skeleton className="w-2/3 h-3" />
            </div>
          ))}
        </div>
      ) : !loading && !error && videos.length === 0 ? (
        <GlassCard hover={false} className="border border-slate-800/80 px-6 py-12 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-slate-700 bg-slate-900 text-slate-400">
            <Film className="h-7 w-7" />
          </div>
          <h4 className="mt-4 text-lg font-extrabold text-white">No matches this time</h4>
          <p className="mx-auto mt-1 max-w-md text-sm leading-relaxed text-slate-400">
            Try a different keyword or choose one of the categories above to explore more videos.
          </p>
          <button
            onClick={() => {
              setQuery("");
              setSubmittedQuery("all");
              setOrder("latest");
              void load("all", "latest", 1);
            }}
            className="mt-5 inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-bold text-slate-200 transition hover:border-indigo-400/50 hover:bg-slate-800"
          >
            <RefreshCw className="h-4 w-4" /> Browse latest videos
          </button>
        </GlassCard>
      ) : videos.length === 0 ? null : (
        <>
          {loading && (
            <p className="text-xs font-semibold text-indigo-200" role="status">
              <Loader2 className="mr-2 inline h-3.5 w-3.5 animate-spin" /> Refreshing results — keeping the last loaded videos visible.
            </p>
          )}
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3 2xl:grid-cols-4">
            {videos.map((video) => (
              <motion.div
                key={video.id}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25 }}
                className="group relative rounded-2xl border border-slate-800 bg-slate-900/55 p-2.5 text-left shadow-md shadow-slate-950/20 transition duration-200 hover:-translate-y-0.5 hover:border-indigo-400/50 hover:bg-slate-900 sm:p-3.5"
              >
                <Link
                  href={videoDetailHref(video.id)}
                  onClick={saveBrowsePosition}
                  aria-label={`Open video: ${video.title}`}
                  className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                <div className="relative aspect-video rounded-2xl overflow-hidden bg-slate-900 border border-slate-800">
                  {ageConfirmed && video.default_thumb?.src ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={video.default_thumb.src}
                      alt={video.title}
                      loading="lazy"
                      className="absolute inset-0 w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center text-slate-600">
                      <Film className="w-8 h-8" />
                    </div>
                  )}
                  <span className="absolute inset-0 flex items-center justify-center bg-black/10 transition-colors group-hover:bg-black/40 group-focus-visible:bg-black/40">
                    <span className="flex h-12 w-12 items-center justify-center rounded-full bg-white/95 text-slate-950 shadow-lg transition-transform group-hover:scale-105 group-focus-visible:scale-105">
                      <Play className="ml-0.5 h-5 w-5 fill-current" />
                    </span>
                  </span>
                  <span className="absolute bottom-2 right-2 px-1.5 py-0.5 rounded-md bg-black/80 text-white text-xs font-bold">
                    {video.length_min}
                  </span>
                </div>
                <h4 className="mt-2.5 line-clamp-2 min-h-[2.5rem] text-sm font-extrabold leading-snug text-slate-100 transition-colors group-hover:text-indigo-200 sm:mt-3 sm:text-base xl:text-lg">
                  {video.title}
                </h4>
                <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[10px] font-semibold text-slate-400 sm:gap-x-3 sm:text-xs">
                  <span className="inline-flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5 text-slate-500" /> {formatViews(video.views)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Star className="h-3.5 w-3.5 text-amber-400" /> {video.rate}
                  </span>
                  <span className="ml-auto hidden text-slate-500 sm:inline">{video.added.slice(0, 10)}</span>
                </div>
                </Link>
                {ageConfirmed && (
                  <button
                    onClick={() => toggleSave(video)}
                    aria-label={savedVideos.some((saved) => saved.id === video.id) ? `Remove ${video.title} from saved videos` : `Save ${video.title} for later`}
                    title={savedVideos.some((saved) => saved.id === video.id) ? "Remove saved video" : "Save for later"}
                    className="absolute right-5 top-5 z-10 rounded-lg border border-white/15 bg-slate-950/80 p-2 text-indigo-100 shadow-lg backdrop-blur transition hover:bg-indigo-600"
                  >
                    {savedVideos.some((saved) => saved.id === video.id) ? <BookmarkCheck className="h-4 w-4" /> : <Bookmark className="h-4 w-4" />}
                  </button>
                )}
              </motion.div>
            ))}
          </div>

          <nav aria-label="Video result pages" className="flex items-center justify-between gap-3 pt-2">
            {page > 1 ? (
              <Link
                href={pageHref(page - 1)}
                onClick={(event) => {
                  if (loading) event.preventDefault();
                  else changePage(page - 1);
                }}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-700 bg-slate-800/80 px-4 py-2.5 text-sm font-bold text-slate-200 transition-all hover:bg-slate-800"
              >
                <ChevronLeft className="h-4 w-4" /> Previous
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-800 bg-slate-900/50 px-4 py-2.5 text-sm font-bold text-slate-600">
                <ChevronLeft className="h-4 w-4" /> Previous
              </span>
            )}
            <span className="text-xs font-bold text-slate-500">Page {page} / {totalPages.toLocaleString()}</span>
            {page < totalPages ? (
              <Link
                href={pageHref(page + 1)}
                onClick={(event) => {
                  if (loading) event.preventDefault();
                  else changePage(page + 1, true);
                }}
                className="inline-flex items-center gap-1.5 rounded-2xl border border-indigo-400/30 bg-indigo-500/10 px-4 py-2.5 text-sm font-bold text-indigo-100 transition-all hover:bg-indigo-500/20"
              >
                {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Load more videos <ChevronRight className="h-4 w-4" />
              </Link>
            ) : (
              <span className="inline-flex items-center gap-1.5 rounded-2xl border border-slate-800 bg-slate-900/50 px-4 py-2.5 text-sm font-bold text-slate-600">
                Next <ChevronRight className="h-4 w-4" />
              </span>
            )}
          </nav>
        </>
      )}

      <p className="text-xs text-slate-500 leading-relaxed">
        External videos are provided by the{" "}
        <a href="https://www.eporner.com/api/v2/" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-slate-400">
          Eporner API v2
        </a>{" "}
        and hosted on eporner.com. VibePulse does not host, upload or moderate this content.
        Use is subject to Eporner&apos;s{" "}
        <a href={EPORNER_TERMS_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-slate-400">
          terms of use
        </a>
        . Report a problem on the source site.
      </p>
    </div>
  );
}
