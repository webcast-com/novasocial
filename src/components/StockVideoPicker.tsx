"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  Check,
  ExternalLink,
  Film,
  Loader2,
  RectangleHorizontal,
  RectangleVertical,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import {
  StockVideoError,
  defaultStockProvider,
  formatClipDuration,
  providerDocsUrl,
  providerKeyName,
  providerLabel,
  searchStockVideos,
  stockProviders,
  type StockOrientation,
  type StockProvider,
  type StockVideo,
} from "@/lib/stock/videos";

const PAGE_SIZE = 12;
const SUGGESTED_QUERIES = ["nature", "city", "fitness", "food", "music", "travel"];

interface Props {
  onClose: () => void;
  /** Publish the chosen clip as a reel. Rejections are shown inline by the caller. */
  onPublish: (video: StockVideo, input: { title: string; caption: string }) => Promise<void>;
  publishing?: boolean;
}

/**
 * Royalty-free clip browser for VibeReels.
 *
 * A clip becomes a normal post (`media_type = "video"`, `media_url` pointing at
 * the provider CDN), so reactions, saves, shares, points and the leaderboard all
 * work unchanged — no schema change, no upload, no server.
 */
export default function StockVideoPicker({ onClose, onPublish, publishing = false }: Props) {
  const configured = stockProviders();
  const [provider, setProvider] = useState<StockProvider | null>(() => defaultStockProvider());
  const [query, setQuery] = useState("");
  const [submittedQuery, setSubmittedQuery] = useState("");
  const [orientation, setOrientation] = useState<StockOrientation>("portrait");
  const [results, setResults] = useState<StockVideo[]>([]);
  const [page, setPage] = useState(1);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<StockVideo | null>(null);
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");

  const activeRequest = useRef<AbortController | null>(null);

  const runSearch = useCallback(
    async (targetPage: number, append: boolean, searchQuery: string) => {
      if (!provider) return;
      activeRequest.current?.abort();
      const controller = new AbortController();
      activeRequest.current = controller;

      if (append) setLoadingMore(true);
      else {
        setLoading(true);
        setResults([]);
        setHasMore(false);
      }
      setError(null);

      try {
        const result = await searchStockVideos({
          provider,
          query: searchQuery,
          orientation,
          page: targetPage,
          perPage: PAGE_SIZE,
          signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        setResults((previous) =>
          append
            ? [...previous, ...result.videos.filter((video) => !previous.some((item) => item.id === video.id))]
            : result.videos
        );
        setPage(result.page);
        setHasMore(result.hasMore);
      } catch (caught) {
        if (controller.signal.aborted) return;
        setError(caught instanceof StockVideoError ? caught.message : "Could not load stock videos.");
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
          setLoadingMore(false);
        }
      }
    },
    [orientation, provider]
  );

  // Debounce typing so a search costs one request, not one per keystroke.
  useEffect(() => {
    const timer = window.setTimeout(() => setSubmittedQuery(query.trim()), 400);
    return () => window.clearTimeout(timer);
  }, [query]);

  // The parent mounts this component per opening, so a fresh visit always shows
  // page one of the current provider/orientation. Dispatching from a timer keeps
  // the first request out of the render commit (same pattern as the feeds).
  useEffect(() => {
    if (!provider) return;
    const timer = window.setTimeout(() => {
      // Pixabay has no browse feed, so an empty box waits for a search term
      // instead of firing a request that can only fail.
      if (provider === "pixabay" && submittedQuery.length === 0) {
        setResults([]);
        setError(null);
        setLoading(false);
        return;
      }
      void runSearch(1, false, submittedQuery);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [provider, orientation, submittedQuery, runSearch]);

  // Drop in-flight requests when the modal closes or the component unmounts.
  useEffect(() => () => activeRequest.current?.abort(), []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const chooseVideo = (video: StockVideo) => {
    setSelected(video);
    setTitle(video.title);
  };

  const publish = async () => {
    if (!selected || !title.trim() || publishing) return;
    await onPublish(selected, { title: title.trim(), caption });
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-end justify-center bg-slate-950/85 p-0 backdrop-blur-sm sm:items-center sm:p-5">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="stock-library-title"
        className="flex max-h-[92vh] w-full max-w-3xl flex-col overflow-hidden rounded-t-3xl border border-slate-700 bg-slate-900 shadow-2xl sm:max-h-[88vh] sm:rounded-3xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-800 px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-tr from-fuchsia-500 to-indigo-600 text-white shadow-lg shadow-fuchsia-600/20">
              <ClapperboardIcon />
            </span>
            <div>
              <h3 id="stock-library-title" className="text-lg font-black text-white">
                Stock clip library
              </h3>
              <p className="mt-0.5 text-xs text-slate-400">
                Royalty-free video from Pexels &amp; Pixabay — credited in the post automatically.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close stock clip library"
            className="rounded-full p-1.5 text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {configured.length === 0 ? <SetupNotice /> : null}

        {configured.length > 0 ? (
          <>
            {/* Search + filters */}
            <div className="space-y-3 border-b border-slate-800 px-5 py-3 sm:px-6">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[180px] flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                  <input
                    type="search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search clips — ocean, skyline, dance…"
                    aria-label="Search stock videos"
                    className="w-full rounded-2xl border border-slate-700 bg-slate-950 py-2.5 pl-9 pr-3 text-sm font-medium text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                  />
                </div>

                <div className="flex rounded-2xl border border-slate-700 bg-slate-950 p-1" role="group" aria-label="Clip orientation">
                  {(
                    [
                      { value: "portrait" as const, label: "Vertical", Icon: RectangleVertical },
                      { value: "landscape" as const, label: "Landscape", Icon: RectangleHorizontal },
                    ]
                  ).map(({ value, label, Icon }) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setOrientation(value)}
                      aria-pressed={orientation === value}
                      className={`flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[11px] font-black transition-colors ${
                        orientation === value
                          ? "bg-indigo-600 text-white"
                          : "text-slate-400 hover:text-white"
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {configured.length > 1 ? (
                  <div className="flex gap-1" role="group" aria-label="Stock video provider">
                    {configured.map((option) => (
                      <button
                        key={option}
                        type="button"
                        onClick={() => setProvider(option)}
                        aria-pressed={provider === option}
                        className={`rounded-full px-3 py-1 text-[11px] font-black transition-colors ${
                          provider === option
                            ? "bg-slate-700 text-white"
                            : "bg-slate-800/60 text-slate-400 hover:text-white"
                        }`}
                      >
                        {providerLabel(option)}
                      </button>
                    ))}
                  </div>
                ) : null}

                {query.trim().length === 0
                  ? SUGGESTED_QUERIES.map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => setQuery(suggestion)}
                        className="rounded-full border border-slate-700 px-2.5 py-1 text-[11px] font-bold text-slate-300 transition-colors hover:border-indigo-500 hover:text-white"
                      >
                        {suggestion}
                      </button>
                    ))
                  : null}
              </div>
            </div>

            {/* Results */}
            <div className="min-h-[180px] flex-1 overflow-y-auto px-5 py-4 sm:px-6">
              {error ? (
                <div className="flex items-start gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                  <p>{error}</p>
                </div>
              ) : loading ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                  {Array.from({ length: 6 }).map((_, index) => (
                    <div
                      key={index}
                      className="aspect-[9/13] animate-pulse rounded-2xl border border-slate-800 bg-slate-800/50"
                    />
                  ))}
                </div>
              ) : results.length === 0 ? (
                <div className="py-12 text-center">
                  <Film className="mx-auto h-10 w-10 text-slate-600" />
                  <p className="mt-3 text-sm font-bold text-white">
                    {submittedQuery.length === 0 ? "Search the library" : "No clips for that search"}
                  </p>
                  <p className="mt-1 text-xs text-slate-400">
                    {submittedQuery.length === 0
                      ? "Type a word above — try nature, city, or food."
                      : "Try a broader word, or switch the orientation filter."}
                  </p>
                </div>
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                    {results.map((video) => {
                      const isSelected = selected?.id === video.id;
                      return (
                        <button
                          key={video.id}
                          type="button"
                          onClick={() => chooseVideo(video)}
                          aria-pressed={isSelected}
                          aria-label={`Use ${video.title} by ${video.creditName}`}
                          className={`group relative overflow-hidden rounded-2xl border text-left transition-all ${
                            isSelected
                              ? "border-fuchsia-400 ring-2 ring-fuchsia-500/40"
                              : "border-slate-700 hover:border-slate-500"
                          }`}
                        >
                          {video.posterUrl ? (
                            <img
                              src={video.posterUrl}
                              alt=""
                              loading="lazy"
                              className="aspect-[9/13] w-full bg-slate-800 object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                          ) : (
                            <span className="flex aspect-[9/13] w-full items-center justify-center bg-gradient-to-br from-slate-800 via-slate-900 to-indigo-950">
                              <Film className="h-7 w-7 text-slate-600" />
                            </span>
                          )}

                          {formatClipDuration(video.durationSeconds) ? (
                            <span className="absolute right-1.5 top-1.5 rounded-full bg-black/70 px-1.5 py-0.5 text-[10px] font-black text-white">
                              {formatClipDuration(video.durationSeconds)}
                            </span>
                          ) : null}

                          {isSelected ? (
                            <span className="absolute left-1.5 top-1.5 flex h-6 w-6 items-center justify-center rounded-full bg-fuchsia-500 text-white shadow">
                              <Check className="h-3.5 w-3.5" strokeWidth={3} />
                            </span>
                          ) : null}

                          <span className="absolute inset-x-0 bottom-0 block bg-gradient-to-t from-black via-black/70 to-transparent p-2 pt-6">
                            <span className="block truncate text-[11px] font-bold text-white">
                              {video.title}
                            </span>
                            <span className="block truncate text-[10px] text-slate-300">
                              by {video.creditName}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {hasMore ? (
                    <div className="mt-4 flex justify-center">
                      <button
                        type="button"
                        disabled={loadingMore}
                        onClick={() => void runSearch(page + 1, true, submittedQuery)}
                        className="inline-flex items-center gap-2 rounded-2xl border border-slate-700 px-4 py-2 text-xs font-black text-slate-200 transition-colors hover:border-indigo-500 hover:text-white disabled:opacity-50"
                      >
                        {loadingMore ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                        {loadingMore ? "Loading…" : "Load more clips"}
                      </button>
                    </div>
                  ) : null}

                  <p className="mt-4 flex flex-wrap items-center justify-center gap-1 text-center text-[10px] text-slate-500">
                    <Sparkles className="h-3 w-3" />
                    Free for commercial use under the {provider ? providerLabel(provider) : "provider"}{" "}
                    licence.
                    <a
                      href="https://www.pexels.com/license/"
                      target="_blank"
                      rel="noreferrer noopener"
                      className="inline-flex items-center gap-0.5 font-bold text-slate-400 hover:text-slate-200"
                    >
                      Licence terms <ExternalLink className="h-2.5 w-2.5" />
                    </a>
                  </p>
                </>
              )}
            </div>

            {/* Selection footer */}
            {selected ? (
              <div className="space-y-3 border-t border-slate-800 bg-slate-950/70 px-5 py-4 sm:px-6">
                <div className="flex gap-3">
                  <div className="relative h-20 w-14 shrink-0 overflow-hidden rounded-xl border border-slate-700 bg-black">
                    <video
                      src={selected.videoUrl}
                      poster={selected.posterUrl ?? undefined}
                      controls
                      playsInline
                      preload="metadata"
                      className="h-full w-full object-cover"
                    />
                  </div>
                  <div className="min-w-0 flex-1 space-y-2">
                    <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400">
                      Reel title
                      <input
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        maxLength={200}
                        placeholder="Give your reel a title"
                        className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-semibold normal-case tracking-normal text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                      />
                    </label>
                    <label className="block text-[10px] font-black uppercase tracking-wider text-slate-400">
                      Caption <span className="normal-case tracking-normal text-slate-500">(optional)</span>
                      <input
                        value={caption}
                        onChange={(event) => setCaption(event.target.value)}
                        maxLength={280}
                        placeholder="What should the community notice?"
                        className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-sm font-medium normal-case tracking-normal text-white placeholder:text-slate-500 focus:border-indigo-500 focus:outline-none"
                      />
                    </label>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="min-w-0 flex-1 truncate text-[10px] text-slate-500">
                    Credit: {selected.creditName} ·{" "}
                    <a
                      href={selected.pageUrl}
                      target="_blank"
                      rel="noreferrer noopener"
                      className="underline hover:text-slate-300"
                    >
                      {selected.providerLabel}
                    </a>
                  </p>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setSelected(null)}
                      className="rounded-xl px-3 py-2 text-xs font-black text-slate-400 hover:text-white"
                    >
                      Change clip
                    </button>
                    <button
                      type="button"
                      onClick={() => void publish()}
                      disabled={publishing || title.trim().length === 0}
                      className="inline-flex items-center gap-2 rounded-xl bg-fuchsia-600 px-4 py-2 text-xs font-black text-white transition-colors hover:bg-fuchsia-500 disabled:opacity-50"
                    >
                      {publishing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                      {publishing ? "Publishing…" : "Publish to VibeReels"}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex items-center justify-between gap-2 border-t border-slate-800 px-5 py-3 text-[11px] text-slate-400 sm:px-6">
                <span>Pick a clip to preview and publish.</span>
                <span className="flex items-center gap-1">
                  Powered by {configured.map((option) => providerLabel(option)).join(" & ")}
                </span>
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
}

function ClapperboardIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z" />
      <path d="m6.2 5.3 3.1 3.9" />
      <path d="m12.4 3.4 3.1 4" />
      <path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z" />
    </svg>
  );
}

function SetupNotice() {
  return (
    <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-5 sm:px-6">
      <div className="flex items-start gap-3 rounded-2xl border border-indigo-500/30 bg-indigo-500/10 p-4">
        <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-indigo-300" />
        <div className="text-sm text-indigo-100">
          <p className="font-black">Switch on the stock library</p>
          <p className="mt-1 text-xs leading-relaxed text-indigo-200/90">
            Add a free API key for either provider, then rebuild. Both keys are read at build time
            because the site is a static export — no server, no secret storage.
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {(["pexels", "pixabay"] as const).map((provider) => (
          <div key={provider} className="rounded-2xl border border-slate-700 bg-slate-950/60 p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-black text-white">{providerLabel(provider)}</p>
              <a
                href={providerDocsUrl(provider)}
                target="_blank"
                rel="noreferrer noopener"
                className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-300 hover:text-indigo-200"
              >
                Get a key <ExternalLink className="h-2.5 w-2.5" />
              </a>
            </div>
            <code className="mt-2 block overflow-x-auto rounded-lg bg-slate-900 px-3 py-2 text-[11px] text-emerald-300">
              {providerKeyName(provider)}=…
            </code>
          </div>
        ))}
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-[11px] leading-relaxed text-slate-400">
        <p className="font-black text-slate-200">Where to put it</p>
        <p className="mt-1">
          Locally: copy into <code className="text-emerald-300">.env.local</code>. On GitHub Pages:
          add a repository <em>variable</em> with the same name (Settings → Secrets and variables →
          Actions → Variables); the workflow forwards it into the build.
        </p>
      </div>
    </div>
  );
}
