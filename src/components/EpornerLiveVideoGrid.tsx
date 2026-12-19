"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Film, Loader2, RefreshCw } from "lucide-react";
import EpornerVideoCard from "@/components/EpornerVideoCard";
import { useAgeConfirmation } from "@/components/discover/AgeGatedMedia";
import { searchVideos } from "@/lib/eporner/client";
import {
  LIVE_CATALOG_LIMIT,
  LIVE_CATALOG_PAGE_SIZE,
  LIVE_CATALOG_REFRESH_MS,
  mergeLiveVideos,
  normalizeLiveVideos,
} from "@/lib/eporner/live-catalog";
import { externalVideoPath, legacyVideoPath } from "@/lib/eporner/static-routes";
import type { EpornerVideo } from "@/lib/eporner/types";

/**
 * The server snapshot is the initial HTML. In the browser, refresh only the
 * visible listing grid; permanent routes and sitemaps remain deployment-time
 * artifacts. New IDs use the existing interactive detail route because their
 * permanent static page does not exist until the next build.
 */
export default function EpornerLiveVideoGrid({
  initialVideos,
  limit = LIVE_CATALOG_LIMIT,
}: {
  initialVideos: EpornerVideo[];
  limit?: number;
}) {
  const [videos, setVideos] = useState<EpornerVideo[]>(() => initialVideos.slice(0, limit));
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [ageConfirmed] = useAgeConfirmation();
  const permanentIds = useMemo(() => new Set(initialVideos.map((video) => video.id)), [initialVideos]);
  const requestRef = useRef(0);
  const inFlightRef = useRef(false);

  const load = useCallback(async () => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    const requestId = ++requestRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await searchVideos({
        query: "all",
        page: 1,
        per_page: LIVE_CATALOG_PAGE_SIZE,
        order: "latest",
        thumbsize: "medium",
        thumbs: "default",
        fields: ["categories", "pornstars", "quality"],
      });
      if (requestId !== requestRef.current) return;
      const incoming = normalizeLiveVideos(result.videos);
      if (!incoming.length) {
        setError("The live provider returned no validated listings. The last good snapshot is still shown.");
        return;
      }
      setVideos((current) => mergeLiveVideos(incoming, current, limit));
      setError(null);
    } catch (cause) {
      if (requestId === requestRef.current) {
        setError(cause instanceof Error ? cause.message : "The live catalog could not be refreshed. The last good snapshot is still shown.");
      }
    } finally {
      if (requestId === requestRef.current) {
        inFlightRef.current = false;
        setLoading(false);
      }
    }
  }, [limit]);

  useEffect(() => {
    const first = window.setTimeout(() => {
      if (!document.hidden) void load();
    }, 0);
    const timer = window.setInterval(() => {
      if (!document.hidden) void load();
    }, LIVE_CATALOG_REFRESH_MS);
    const refreshVisible = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", refreshVisible);
    window.addEventListener("focus", refreshVisible);
    return () => {
      requestRef.current += 1;
      inFlightRef.current = false;
      window.clearTimeout(first);
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshVisible);
      window.removeEventListener("focus", refreshVisible);
    };
  }, [load]);

  const visible = videos.slice(0, limit);
  return (
    <section data-live-video-grid aria-labelledby="live-video-grid-heading" className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Live external catalog · 18+</p>
          <h2 id="live-video-grid-heading" className="mt-1 text-xl font-black text-white">Popular snapshot listings</h2>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-400">The build-time snapshot is shown first; live results refresh every five minutes while this page is open. Permanent pages and sitemaps update on deployment.</p>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-indigo-200 transition hover:border-indigo-400/50 disabled:cursor-wait disabled:opacity-60"
        >
          {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />}
          {loading ? "Refreshing" : "Refresh live"}
        </button>
      </div>
      {error && <p role="alert" className="rounded-2xl border border-amber-500/20 bg-amber-950/20 p-3 text-xs leading-relaxed text-amber-100">{error} Last good listings remain visible.</p>}
      {loading && visible.length > 0 && <p role="status" className="text-xs font-semibold text-indigo-200">Refreshing live results — keeping the last good listings visible.</p>}
      {visible.length ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
          {visible.map((video) => (
            <EpornerVideoCard
              key={video.id}
              video={video}
              href={permanentIds.has(video.id) ? externalVideoPath(video.id) : legacyVideoPath(video.id)}
              ageConfirmed={ageConfirmed}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-dashed border-slate-700 p-6 text-center">
          <Film className="h-7 w-7 text-slate-600" aria-hidden="true" />
          <p className="text-sm text-slate-400">No validated snapshot listings are available for this page. Live refresh will populate this grid when the provider is reachable.</p>
        </div>
      )}
    </section>
  );
}
