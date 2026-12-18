"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import {
  Search,
  Play,
  Eye,
  Star,
  X,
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
import { AGE_KEY } from "@/lib/eporner/constants";
import { getCategoryChipClasses } from "@/lib/eporner/category-colors";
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

  // Age gate state is browser-only; read it after mount to avoid hydration mismatch.
  // This effect syncs with an external system (localStorage), which is the
  // intended use of effects — the lint rule is a heuristic false positive here.
  useEffect(() => {
    try {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setAgeConfirmed(window.localStorage.getItem(AGE_KEY) === "1");
    } catch {
      setAgeConfirmed(false);
    }
  }, []);

  const confirmAge = () => {
    try {
      window.localStorage.setItem(AGE_KEY, "1");
    } catch {
      /* private mode — still show the browser for this session */
    }
    setAgeConfirmed(true);
  };

  const load = useCallback(
    async (nextQuery: string, nextOrder: EpornerSearchOrder, nextPage: number) => {
      setLoading(true);
      setError(null);
      try {
        const result = await searchVideos({
          query: nextQuery || "all",
          order: nextOrder,
          page: nextPage,
          per_page: PER_PAGE,
          thumbsize: "medium",
          thumbs: "default",
        });
        setVideos(result.videos);
        setTotalPages(Math.max(1, result.total_pages));
        setTotalCount(result.total_count);
        setPage(result.page);
      } catch (err) {
        setVideos([]);
        setError(
          err instanceof EpornerError
            ? err.message
            : "Something went wrong while loading external videos."
        );
      } finally {
        setLoading(false);
      }
    },
    []
  );

  // First load + category chips, only after the age gate. A `?q=` link from
  // a video detail page opens Discover directly in that category.
  useEffect(() => {
    if (!ageConfirmed) return;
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
      .then((list) => setCategories(list.categories.slice(0, 24)))
      .catch(() => setCategories([]));
  }, [ageConfirmed, load]);

  const submitSearch = (event: React.FormEvent) => {
    event.preventDefault();
    const next = query.trim() || "all";
    setSubmittedQuery(next);
    void load(next, order, 1);
  };

  const changeOrder = (next: EpornerSearchOrder) => {
    setOrder(next);
    void load(submittedQuery, next, 1);
  };

  const changePage = (next: number) => {
    const clamped = Math.min(Math.max(1, next), totalPages);
    void load(submittedQuery, order, clamped);
  };

  const pickCategory = (category: EpornerCategory) => {
    setQuery(category.name);
    setSubmittedQuery(category.name);
    void load(category.name, order, 1);
  };

  // -------------------------------------------------------------------------
  // Age gate — nothing from the API is fetched or rendered before this.
  // -------------------------------------------------------------------------
  if (!ageConfirmed) {
    return (
      <div className="max-w-2xl mx-auto py-10">
        <GlassCard hover={false} className="p-8 sm:p-10 text-center">
          <div className="mx-auto mb-5 w-16 h-16 rounded-2xl bg-gradient-to-tr from-rose-600 to-red-500 flex items-center justify-center shadow-[0_8px_24px_rgba(225,29,72,0.35)]">
            <ShieldAlert className="w-8 h-8 text-white" />
          </div>
          <span className="inline-flex px-2.5 py-1 rounded-full bg-rose-500/15 text-rose-300 border border-rose-500/30 text-xs font-black uppercase tracking-wider">
            18+ · External content
          </span>
          <h2 className="mt-4 text-3xl sm:text-4xl font-black text-white tracking-tight">
            Adults only — please confirm
          </h2>
          <p className="mt-3 text-sm sm:text-base text-slate-300 font-medium leading-relaxed">
            <strong className="text-slate-200">Discover</strong> streams external adult videos via the{" "}
            <a
              href="https://www.eporner.com/api/v2/"
              target="_blank"
              rel="noreferrer"
              className="text-indigo-300 hover:text-indigo-200 underline underline-offset-2"
            >
              Eporner API v2
            </a>
            . This content is hosted by a third party, is not uploaded by VibePulse members, and
            is kept separate from the community feed, Reels and chat. You must be 18 or older
            (or the age of majority where you live) to continue.
          </p>
          <div className="mt-7 flex flex-col sm:flex-row gap-3 justify-center">
            <button
              onClick={confirmAge}
              className="px-6 py-3 rounded-2xl bg-gradient-to-r from-rose-600 to-red-500 hover:from-rose-500 hover:to-red-400 text-white font-black text-sm transition-all shadow-[0_8px_24px_rgba(225,29,72,0.3)]"
            >
              I am 18+ — enter Discover
            </button>
            <Link
              href="/"
              className="px-6 py-3 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 font-bold text-sm transition-all text-center"
            >
              Go back to the feed
            </Link>
          </div>
          <p className="mt-6 text-xs text-slate-500">
            By entering you agree to Eporner&apos;s{" "}
            <a href={EPORNER_TERMS_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-slate-300">
              terms of use
            </a>
            . Your confirmation is stored only in this browser.
          </p>
        </GlassCard>
      </div>
    );
  }

  return (
    <div className="space-y-6">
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
          <button
            onClick={() => {
              try {
                window.localStorage.removeItem(AGE_KEY);
              } catch {
                /* ignore */
              }
            setAgeConfirmed(false);
            }}
            className="inline-flex shrink-0 items-center justify-center gap-2 self-start rounded-xl border border-slate-700 bg-slate-950/50 px-4 py-2.5 text-sm font-bold text-slate-300 transition hover:border-slate-500 hover:bg-slate-900 hover:text-white sm:self-auto"
          >
            <X className="h-4 w-4" /> Leave 18+ area
          </button>
        </div>
      </section>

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
            <div className="mb-2 flex items-center justify-between gap-3">
              <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Popular categories</span>
              <span className="text-[11px] text-slate-600">Scroll to explore</span>
            </div>
            <div className="-mx-1 flex snap-x gap-2 overflow-x-auto px-1 pb-1 [scrollbar-width:thin]">
              {categories.map((category) => (
                <button
                  key={category.id}
                  onClick={() => pickCategory(category)}
                  aria-pressed={submittedQuery === category.name}
                  className={`shrink-0 snap-start rounded-full border px-3 py-1.5 text-xs font-semibold transition-all focus-visible:outline-none focus-visible:ring-2 ${getCategoryChipClasses(
                    category.id,
                    submittedQuery === category.name
                  )}`}
                >
                  {category.name}
                </button>
              ))}
            </div>
          </div>
        )}
      </GlassCard>

      {/* Results */}
      <div className="flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Video library</p>
          <h3 className="mt-1 text-xl font-black text-white sm:text-2xl">
            {submittedQuery === "all" ? "Browse videos" : `Results for “${submittedQuery}”`}
          </h3>
        </div>
        {!error && !loading && videos.length > 0 && (
          <p className="text-sm font-medium text-slate-400">
            <span className="font-bold text-slate-200">{totalCount.toLocaleString()}</span> videos
            <span className="mx-2 text-slate-700">·</span>Page {page} of {totalPages.toLocaleString()}
          </p>
        )}
      </div>
      {error ? (
        <GlassCard hover={false} className="p-8 text-center">
          <p className="text-sm text-rose-300 font-semibold">{error}</p>
          <button
            onClick={() => void load(submittedQuery, order, page)}
            className="mt-4 inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-sm font-bold transition-all"
          >
            <RefreshCw className="w-4 h-4" /> Try again
          </button>
        </GlassCard>
      ) : loading ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
          {Array.from({ length: 8 }).map((_, index) => (
            <div key={index} className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/55 p-3.5">
              <Skeleton className="w-full aspect-video rounded-2xl" />
              <Skeleton className="w-full h-4" />
              <Skeleton className="w-2/3 h-3" />
            </div>
          ))}
        </div>
      ) : videos.length === 0 ? (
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
      ) : (
        <>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4">
            {videos.map((video) => (
              <motion.div
                key={video.id}
                layout
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.25 }}
                className="group rounded-2xl border border-slate-800 bg-slate-900/55 p-3.5 text-left shadow-md shadow-slate-950/20 transition duration-200 hover:-translate-y-0.5 hover:border-indigo-400/50 hover:bg-slate-900"
              >
                <Link
                  href={`/discover/video/?id=${encodeURIComponent(video.id)}`}
                  aria-label={`Open video: ${video.title}`}
                  className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
                >
                <div className="relative aspect-video rounded-2xl overflow-hidden bg-slate-900 border border-slate-800">
                  {video.default_thumb?.src ? (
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
                <h4 className="mt-3 line-clamp-2 min-h-[2.75rem] text-base font-extrabold leading-snug text-slate-100 transition-colors group-hover:text-indigo-200 sm:text-lg">
                  {video.title}
                </h4>
                <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs font-semibold text-slate-400">
                  <span className="inline-flex items-center gap-1.5">
                    <Eye className="h-3.5 w-3.5 text-slate-500" /> {formatViews(video.views)}
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <Star className="h-3.5 w-3.5 text-amber-400" /> {video.rate}
                  </span>
                  <span className="ml-auto text-slate-500">{video.added.slice(0, 10)}</span>
                </div>
                </Link>
              </motion.div>
            ))}
          </div>

          <div className="flex items-center justify-between gap-3 pt-2">
            <button
              onClick={() => changePage(page - 1)}
              disabled={page <= 1 || loading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-slate-800/80 hover:bg-slate-800 disabled:opacity-40 border border-slate-700 text-slate-200 text-sm font-bold transition-all"
            >
              <ChevronLeft className="w-4 h-4" /> Previous
            </button>
            <span className="text-xs text-slate-500 font-bold">
              Page {page} / {totalPages.toLocaleString()}
            </span>
            <button
              onClick={() => changePage(page + 1)}
              disabled={page >= totalPages || loading}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-2xl bg-slate-800/80 hover:bg-slate-800 disabled:opacity-40 border border-slate-700 text-slate-200 text-sm font-bold transition-all"
            >
              Next <ChevronRight className="w-4 h-4" />
            </button>
          </div>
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
