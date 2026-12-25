"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { UserRound } from "lucide-react";
import { AgeGatedImage, useAgeConfirmation } from "@/components/discover/AgeGatedMedia";
import { searchVideos } from "@/lib/eporner/client";
import { epornerPerformerPath } from "@/lib/eporner/performer-catalog";
import { resolvePerformerImages } from "@/lib/eporner/performer-media";
import type { EpornerPornstar } from "@/lib/eporner/types";

const IMAGE_CONCURRENCY = 4;

/** Homepage performer grid: cards mirror the directory's picture rules —
 *  exact-ID listing thumbnails, resolved and loaded only after 18+
 *  confirmation, with an icon fallback until then. */
export default function EpornerHomePerformers({ performers }: { performers: EpornerPornstar[] }) {
  const [ageConfirmed] = useAgeConfirmation();
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const visible = performers.slice(0, 24);

  // Metadata can render before consent, but picture searches and image
  // requests wait for the same 18+ confirmation used by the rest of Discover.
  useEffect(() => {
    if (!ageConfirmed || !performers.length) return;
    let active = true;
    void resolvePerformerImages(performers, searchVideos, {
      limit: Math.min(performers.length, 24),
      concurrency: IMAGE_CONCURRENCY,
    }).then((resolved) => {
      if (active) setThumbnails(Object.fromEntries(resolved));
    }).catch(() => {
      // A failed picture lookup leaves the icon fallback in place.
    });
    return () => { active = false; };
  }, [ageConfirmed, performers]);

  if (!visible.length) return null;

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
      {visible.map((performer) => (
        <Link key={performer.id} href={epornerPerformerPath(performer.id)} className="group flex min-w-0 flex-col items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 p-3 text-center transition hover:border-indigo-400/50">
          <span className="relative flex h-16 w-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-indigo-400/20 bg-indigo-500/10 text-indigo-200">
            <AgeGatedImage
              src={thumbnails[String(performer.id)] ?? ""}
              alt={`${performer.name} — listing thumbnail`}
              className="h-full w-full object-cover"
              fallback={<UserRound className="h-6 w-6" />}
            />
          </span>
          <span className="w-full truncate text-xs font-bold text-slate-200 group-hover:text-indigo-200">{performer.name}</span>
          {performer.videos > 0 && (
            <span className="rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-black text-indigo-300">{performer.videos} videos</span>
          )}
        </Link>
      ))}
    </div>
  );
}
