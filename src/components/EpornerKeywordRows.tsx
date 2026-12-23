"use client";

import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Play, RefreshCw } from "lucide-react";
import EpornerVideoCard from "@/components/EpornerVideoCard";
import { FEATURED_KEYWORDS, KEYWORD_ROW_SIZE, reelsKeywordHref } from "@/lib/eporner/featured-keywords";
import { cachedKeywordRow, loadKeywordRow } from "@/lib/eporner/keyword-rows";
import type { EpornerVideo } from "@/lib/eporner/types";

/** How far each row was scrolled sideways, so coming back from a video shows it again. */
const rowOffsets = new Map<string, number>();

const HEADER_LINK =
  "inline-flex min-h-11 items-center gap-1 rounded-lg px-2 text-xs font-bold text-indigo-300 transition hover:text-indigo-100 sm:px-2.5";
const ARROW =
  "grid h-9 w-9 place-items-center rounded-full border border-slate-700 bg-slate-900 text-slate-300 transition enabled:hover:border-indigo-400/50 enabled:hover:text-white disabled:opacity-30";

interface SharedProps {
  ageConfirmed: boolean;
  savedIds: readonly string[];
  videoHref: (id: string) => string;
  onToggleSave: (video: EpornerVideo) => void;
  /** Called before leaving for a video or the reels page. */
  onOpen: () => void;
  onSeeAll: (keyword: string) => void;
}

/** The same box as a card, so a row is as tall before it has loaded as after. */
function CardPlaceholder() {
  return (
    <div aria-hidden="true">
      <div className="aspect-video rounded-xl bg-slate-800/60" />
      <div className="px-0.5 pb-1 pt-3">
        <div className="h-[2.9em] space-y-1.5 text-xs">
          <div className="h-3 rounded bg-slate-800/60" />
          <div className="h-3 w-2/3 rounded bg-slate-800/60" />
        </div>
        <div className="mt-1 h-4" />
      </div>
    </div>
  );
}

function KeywordRow({
  keyword,
  near,
  ageConfirmed,
  savedIds,
  videoHref,
  onToggleSave,
  onOpen,
  onSeeAll,
}: SharedProps & { keyword: string; near: boolean }) {
  const [videos, setVideos] = useState<EpornerVideo[] | null>(() => cachedKeywordRow(keyword));
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(1);
  const [edges, setEdges] = useState({ start: true, end: false });
  const listRef = useRef<HTMLUListElement>(null);

  useEffect(() => {
    if (!near) return;
    loadKeywordRow(keyword).then(setVideos, () => setFailed(true));
  }, [near, keyword, attempt]);

  const track = useCallback(() => {
    const list = listRef.current;
    if (!list) return;
    rowOffsets.set(keyword, list.scrollLeft);
    const start = list.scrollLeft < 8;
    const end = list.scrollLeft > list.scrollWidth - list.clientWidth - 8;
    setEdges((now) => (now.start === start && now.end === end ? now : { start, end }));
  }, [keyword]);

  useLayoutEffect(() => {
    if (!videos) return;
    listRef.current?.scrollTo({ left: rowOffsets.get(keyword) ?? 0, behavior: "instant" });
    track();
  }, [videos, keyword, track]);

  const turn = (direction: 1 | -1) =>
    listRef.current?.scrollBy({ left: direction * listRef.current.clientWidth * 0.9 });

  const empty = videos?.length === 0;
  const items: Array<EpornerVideo | null> = videos?.length ? videos : Array(KEYWORD_ROW_SIZE).fill(null);

  return (
    <section aria-label={`New in ${keyword}`} data-keyword-row={keyword}>
      <div className="mb-1 flex items-center justify-between gap-3">
        <h3 className="min-w-0 truncate text-lg font-black text-white sm:text-xl">New in {keyword}</h3>
        <div className="flex shrink-0 items-center">
          <Link
            href={reelsKeywordHref(keyword)}
            prefetch={false}
            onClick={onOpen}
            aria-label={`Play ${keyword} reels`}
            className={HEADER_LINK}
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" /> Reels
          </Link>
          <Link
            href={`/discover/?q=${encodeURIComponent(keyword)}`}
            prefetch={false}
            aria-label={`See all ${keyword} videos`}
            onClick={(event) => {
              if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
              event.preventDefault();
              onSeeAll(keyword);
            }}
            className={HEADER_LINK}
          >
            See all
          </Link>
          <div className="ml-1.5 hidden gap-1.5 sm:flex pointer-coarse:hidden">
            <button type="button" onClick={() => turn(-1)} disabled={edges.start} aria-label={`Previous ${keyword} videos`} className={ARROW}>
              <ChevronLeft className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={() => turn(1)} disabled={edges.end || !videos?.length} aria-label={`More ${keyword} videos`} className={ARROW}>
              <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      <div className="relative">
        {/* Up to the edge of the screen on phones, where a cut-off card shows that the row scrolls. */}
        <ul
          ref={listRef}
          onScroll={track}
          aria-busy={near && !videos && !failed}
          className={`no-scrollbar -mx-4 flex snap-x scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 pt-1 motion-safe:scroll-smooth sm:-mx-6 sm:scroll-px-6 sm:gap-4 sm:px-6 lg:-mx-1 lg:scroll-px-1 lg:px-1 ${
            failed || empty ? "invisible" : videos ? "" : "motion-safe:animate-pulse"
          }`}
        >
          {items.map((video, index) => (
            <li key={video?.id ?? index} className="w-[42%] shrink-0 snap-start sm:w-[30%] md:w-[23%] lg:w-[17.5%]">
              {video ? (
                <EpornerVideoCard
                  video={video}
                  href={videoHref(video.id)}
                  ageConfirmed={ageConfirmed}
                  saved={savedIds.includes(video.id)}
                  onToggleSave={onToggleSave}
                  onOpen={onOpen}
                  inNewRow
                />
              ) : (
                <CardPlaceholder />
              )}
            </li>
          ))}
        </ul>
        {(failed || empty) && (
          <div
            role="status"
            className="absolute inset-0 flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-700 px-4 text-center"
          >
            <p className="text-sm text-slate-400">
              {failed ? "These videos could not be loaded." : `No new ${keyword} videos right now.`}
            </p>
            {failed && (
              <button
                type="button"
                onClick={() => {
                  setFailed(false);
                  setAttempt((count) => count + 1);
                }}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-4 text-slate-200 transition hover:border-indigo-400/50"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="text-xs font-bold">Try again</span>
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/**
 * One sideways row of new videos per featured keyword (`data/featured-keywords.json`).
 * A row loads once it comes near the screen, top row first. `ready` holds them all back
 * until the page's own requests are done, because the provider asks for one at a time.
 */
export default function EpornerKeywordRows({ ready, ...shared }: SharedProps & { ready: boolean }) {
  const [near, setNear] = useState<readonly string[]>([]);
  const rowsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!ready || !rowsRef.current) return;
    const observer = new IntersectionObserver(
      (entries) => {
        const reached = entries.filter((entry) => entry.isIntersecting).map((entry) => entry.target as HTMLElement);
        if (!reached.length) return;
        for (const row of reached) observer.unobserve(row);
        setNear((now) => [...now, ...reached.map((row) => row.dataset.keywordRow ?? "")]);
      },
      { rootMargin: "500px 0px" },
    );
    for (const row of rowsRef.current.children) observer.observe(row);
    return () => observer.disconnect();
  }, [ready]);

  if (!FEATURED_KEYWORDS.length) return null;
  return (
    <div ref={rowsRef} className="space-y-6">
      {FEATURED_KEYWORDS.map((keyword) => (
        <KeywordRow key={keyword} keyword={keyword} near={near.includes(keyword)} {...shared} />
      ))}
    </div>
  );
}
