"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronLeft, ChevronRight, Film, Images, X } from "lucide-react";
import { AgeGatedImage, useAgeConfirmation } from "@/components/discover/AgeGatedMedia";
import type { PerformerGalleryItem } from "@/lib/eporner/performer-media";

const kindLabel = (kind: PerformerGalleryItem["kind"]) => {
  if (kind === "frame") return "Frame";
  if (kind === "cover") return "Cover";
  return "Thumbnail";
};

export default function EpornerPerformerGallery({
  items,
  performerName,
  loading = false,
}: {
  items: PerformerGalleryItem[];
  performerName: string;
  loading?: boolean;
}) {
  const [ageConfirmed] = useAgeConfirmation();
  const [activeIndex, setActiveIndex] = useState<number | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const visibleIndex = ageConfirmed && activeIndex !== null && activeIndex < items.length ? activeIndex : null;
  const activeItem = visibleIndex === null ? undefined : items[visibleIndex];

  const close = useCallback(() => setActiveIndex(null), []);
  const step = useCallback((delta: number) => {
    setActiveIndex((current) => {
      if (current === null || items.length < 2) return current;
      return (current + delta + items.length) % items.length;
    });
  }, [items.length]);

  useEffect(() => {
    if (visibleIndex === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
      else if (event.key === "ArrowRight") step(1);
      else if (event.key === "ArrowLeft") step(-1);
    };
    document.addEventListener("keydown", onKeyDown);
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    closeRef.current?.focus();
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (triggerRef.current?.isConnected) triggerRef.current.focus();
    };
  }, [close, step, visibleIndex]);

  if (loading && items.length === 0) {
    return <div role="status" className="space-y-3">
      <p className="text-sm text-slate-400">Loading listing images…</p>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4" aria-hidden="true">
        {Array.from({ length: 8 }, (_, index) => <div key={index} className="aspect-video animate-pulse rounded-xl border border-slate-800 bg-slate-900/60" />)}
      </div>
    </div>;
  }

  if (!items.length) {
    return <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-700 px-5 py-10 text-center">
      <Images className="h-7 w-7 text-slate-600" />
      <p className="mt-3 text-sm font-bold text-slate-300">No listing images yet</p>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-500">No thumbnails or sampled frames were returned for {performerName}&apos;s exact performer-tagged listings.</p>
    </div>;
  }

  return <>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
      {items.map((item, index) => <button
        key={item.src}
        type="button"
        disabled={!ageConfirmed}
        onClick={(event) => {
          triggerRef.current = event.currentTarget;
          setActiveIndex(index);
        }}
        className="group relative aspect-video overflow-hidden rounded-xl border border-slate-800 bg-slate-950 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400 disabled:cursor-not-allowed"
        aria-label={`Open ${item.label} for ${performerName}`}
      >
        <AgeGatedImage
          src={item.src}
          alt={item.label}
          className="absolute inset-0 h-full w-full object-cover transition duration-300 group-hover:scale-105"
          fallback={<span className="flex h-full w-full flex-col items-center justify-center gap-2 text-slate-600">
            <Film className="h-6 w-6" />
            <span className="text-[10px] font-bold uppercase tracking-wider">18+ preview</span>
          </span>}
        />
        <span className="pointer-events-none absolute bottom-2 left-2 rounded-md bg-slate-950/80 px-2 py-1 text-[10px] font-bold uppercase tracking-wider text-slate-200">{kindLabel(item.kind)}</span>
      </button>)}
    </div>

    {visibleIndex !== null && activeItem && <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/95 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`${performerName} image gallery`}
      onClick={(event) => { if (event.target === event.currentTarget) close(); }}
    >
      <div className="flex max-h-[92vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-slate-700 bg-slate-900 shadow-2xl">
        <div className="flex items-center justify-between gap-3 border-b border-slate-800 px-4 py-3">
          <span className="text-xs font-bold text-slate-400">{visibleIndex + 1} / {items.length}</span>
          <button ref={closeRef} type="button" onClick={close} className="rounded-lg border border-slate-700 p-2 text-slate-300 hover:text-white" aria-label="Close image gallery"><X className="h-5 w-5" /></button>
        </div>
        <div className="relative flex min-h-0 flex-1 items-center justify-center bg-slate-950 p-3">
          {items.length > 1 && <button type="button" onClick={() => step(-1)} className="absolute left-3 z-10 rounded-full border border-slate-700 bg-slate-900/90 p-2 text-white" aria-label="Previous image"><ChevronLeft className="h-6 w-6" /></button>}
          <AgeGatedImage
            src={activeItem.src}
            alt={activeItem.label}
            className="max-h-[65vh] max-w-full object-contain"
            fallback={<span className="p-10 text-sm text-slate-400">This image is unavailable.</span>}
          />
          {items.length > 1 && <button type="button" onClick={() => step(1)} className="absolute right-3 z-10 rounded-full border border-slate-700 bg-slate-900/90 p-2 text-white" aria-label="Next image"><ChevronRight className="h-6 w-6" /></button>}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 px-4 py-3">
          <span className="text-xs leading-relaxed text-slate-400">{activeItem.label}</span>
          {activeItem.videoId && <Link href={`/discover/video/?id=${encodeURIComponent(activeItem.videoId)}`} onClick={close} className="text-xs font-bold text-indigo-300 hover:text-indigo-200">Open listing →</Link>}
        </div>
      </div>
    </div>}
  </>;
}
