"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Film, Loader2, Search, UserRound } from "lucide-react";
import { AgeConfirmationPrompt } from "@/components/discover/AgeGatedMedia";
import GlassCard from "@/components/ui/GlassCard";
import { EpornerError, listPornstars } from "@/lib/eporner/client";
import type { EpornerPornstar, EpornerPornstarList } from "@/lib/eporner/types";

const PER_PAGE = 48;

function profileHref(person: EpornerPornstar, page: number): string {
  const params = new URLSearchParams({
    id: String(person.id),
    name: person.name,
    gender: person.gender,
    videos: String(person.videos),
    photos: String(person.photos),
    source: person.url,
    page: String(page),
  });
  return `/discover/pornstars/profile/?${params.toString()}`;
}

export default function EpornerPornstars() {
  const [result, setResult] = useState<EpornerPornstarList | null>(null);
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestId = useRef(0);

  const loadPage = useCallback(async (targetPage: number) => {
    const request = ++requestId.current;
    setLoading(true);
    setError(null);
    try {
      const data = await listPornstars({ page: targetPage, per_page: PER_PAGE });
      if (request !== requestId.current) return;
      setResult(data);
      setPage(data.page);
    } catch (reason) {
      if (request !== requestId.current) return;
      setError(reason instanceof EpornerError ? reason.message : "Could not load performers right now.");
    } finally {
      if (request === requestId.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const requestedPage = Number(new URLSearchParams(window.location.search).get("page"));
    const initialPage = Number.isInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
    // Query string is the source of the initial directory page.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setPage(initialPage);
    void loadPage(initialPage);
    return () => { requestId.current += 1; };
  }, [loadPage]);

  const changePage = (nextPage: number) => {
    const safePage = Math.min(Math.max(nextPage, 1), result?.total_pages ?? 1);
    const params = new URLSearchParams();
    if (safePage > 1) params.set("page", String(safePage));
    window.history.replaceState(null, "", `/discover/pornstars/${params.size ? `?${params.toString()}` : ""}`);
    void loadPage(safePage);
  };

  const visiblePeople = (result?.pornstars ?? []).filter((person) => person.name.toLowerCase().includes(filter.trim().toLowerCase()));

  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <AgeConfirmationPrompt />
      <header className="rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-indigo-950/70 via-slate-950 to-slate-950 p-5 sm:p-7">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">External Eporner directory · 18+</p>
        <h1 className="mt-1 text-2xl font-black text-white sm:text-3xl">Performer directory</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">Browse performer profiles, reported video/photo counts, and related videos. Videos and previews open within VibePulse; source metadata is supplied by Eporner.</p>
      </header>
      <nav aria-label="Discover navigation" className="flex flex-wrap items-center gap-3 text-sm">
        <Link href="/discover/" className="font-semibold text-indigo-200 hover:text-white">Explore all Discover videos</Link>
      </nav>

      <GlassCard hover={false} className="border border-slate-800/80 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-black text-white">Performer directory</h2>
            <p className="mt-1 text-xs text-slate-400">{result ? `${result.total_count.toLocaleString()} performers · page ${page} of ${result.total_pages.toLocaleString()}` : "Loading directory…"}</p>
          </div>
          <label className="relative block w-full sm:max-w-sm">
            <span className="sr-only">Filter performers on this page</span>
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
            <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filter this page by name" className="h-11 w-full rounded-xl border border-slate-700 bg-slate-950 pl-10 pr-4 text-sm text-white outline-none placeholder:text-slate-500 focus:border-indigo-400" />
          </label>
        </div>
      </GlassCard>

      {error && <div role="alert" className="rounded-2xl border border-rose-500/20 bg-rose-950/20 p-4 text-sm text-rose-200">{error}<button onClick={() => void loadPage(page)} className="ml-3 font-bold underline underline-offset-2">Retry</button></div>}
      {loading && !result ? (
        <div className="flex items-center justify-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/50 p-10 text-sm text-slate-300" role="status"><Loader2 className="h-5 w-5 animate-spin text-indigo-400" />Loading performers…</div>
      ) : !loading && result && visiblePeople.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-700 p-10 text-center text-sm text-slate-400">No performers match this page filter.</div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {visiblePeople.map((person) => (
            <Link key={person.id} href={profileHref(person, page)} className="group flex min-w-0 items-center gap-3 rounded-2xl border border-slate-800 bg-slate-900/60 p-4 transition hover:border-indigo-400/45 hover:bg-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-indigo-400/20 bg-indigo-500/10 text-indigo-200"><UserRound className="h-5 w-5" /></span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-extrabold text-white group-hover:text-indigo-200">{person.name}</span>
                <span className="mt-1 block text-[11px] font-semibold capitalize text-slate-500">{person.gender}</span>
                <span className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-slate-400"><span className="inline-flex items-center gap-1"><Film className="h-3.5 w-3.5" />{person.videos.toLocaleString()} videos</span><span>{person.photos.toLocaleString()} photos listed</span></span>
              </span>
              <span aria-hidden="true" className="text-slate-600 transition group-hover:translate-x-0.5 group-hover:text-indigo-300">→</span>
            </Link>
          ))}
        </div>
      )}

      {result && result.total_pages > 1 && (
        <nav aria-label="Performer directory pages" className="flex items-center justify-between gap-3">
          <button onClick={() => changePage(page - 1)} disabled={page <= 1 || loading} className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2.5 text-sm font-bold text-slate-200 disabled:opacity-40">Previous</button>
          <span className="text-xs font-bold text-slate-500">Page {page} / {result.total_pages.toLocaleString()}</span>
          <button onClick={() => changePage(page + 1)} disabled={page >= result.total_pages || loading} className="rounded-xl border border-indigo-400/25 bg-indigo-500/10 px-4 py-2.5 text-sm font-bold text-indigo-100 disabled:opacity-40">Next</button>
        </nav>
      )}
      <p className="text-xs leading-relaxed text-slate-500">The directory provides performer names and counts. Individual photo files are not included in this API response; video preview images remain age-gated.</p>
    </div>
  );
}
