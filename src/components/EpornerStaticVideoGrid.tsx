import Link from "next/link";
import { Film } from "lucide-react";
import { AgeGatedImage } from "@/components/discover/AgeGatedMedia";
import { externalVideoPath } from "@/lib/eporner/static-routes";
import type { EpornerVideo } from "@/lib/eporner/types";

/**
 * Server-rendered catalog cards. AgeGatedImage keeps the initial HTML free of
 * remote image requests and only creates one after the visitor consents.
 */
export default function EpornerStaticVideoGrid({
  videos,
  eyebrow = "Validated external metadata · 18+",
  heading = "Build-time catalog snapshot",
  emptyMessage = "No validated snapshot listings are available for this page.",
  limit,
}: {
  videos: EpornerVideo[];
  eyebrow?: string;
  heading?: string;
  emptyMessage?: string;
  limit?: number;
}) {
  const visible = typeof limit === "number" ? videos.slice(0, limit) : videos;
  return (
    <section data-static-video-grid aria-labelledby="static-video-grid-heading" className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/35 p-4 sm:p-5">
      <div>
        {eyebrow && <p className="mb-1 text-xs font-black uppercase tracking-[0.16em] text-indigo-300">{eyebrow}</p>}
        <h2 id="static-video-grid-heading" className="text-xl font-black text-white">{heading}</h2>
      </div>
      {visible.length ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
          {visible.map((video) => (
            <article key={video.id} className="min-w-0 overflow-hidden rounded-2xl border border-slate-800 bg-slate-950/70">
              <Link href={externalVideoPath(video.id)} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
                <span className="relative block aspect-video overflow-hidden bg-slate-900">
                  <AgeGatedImage
                    src={video.default_thumb?.src ?? ""}
                    alt=""
                    className="h-full w-full object-cover"
                    fallback={<Film className="h-7 w-7 text-slate-600" aria-hidden="true" />}
                  />
                </span>
                <span className="block p-3">
                  <h3 className="line-clamp-2 text-sm font-bold leading-snug text-slate-100">{video.title}</h3>
                  <span className="mt-2 block text-[11px] font-semibold text-slate-500">{video.views.toLocaleString()} views{video.length_min ? ` · ${video.length_min}` : ""}</span>
                </span>
              </Link>
            </article>
          ))}
        </div>
      ) : <p className="rounded-2xl border border-dashed border-slate-700 p-6 text-sm text-slate-400">{emptyMessage}</p>}
    </section>
  );
}
