import Link from "next/link";
import { AgeGatedThumbnail } from "@/components/discover/AgeGatedMedia";
import type { DiscoverVideo } from "@/lib/discover/catalog";

export default function CuratedVideoCard({ video }: { video: DiscoverVideo }) {
  return (
    <article className="overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/60 transition hover:border-indigo-400/45 hover:bg-slate-900">
      <Link href={`/discover/video/${video.slug}/`} className="block focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400">
        <AgeGatedThumbnail src={video.thumbnailUrl} alt={video.title} className="aspect-video w-full" />
        <div className="p-3.5 sm:p-4">
          <h3 className="line-clamp-2 min-h-10 text-sm font-extrabold leading-snug text-slate-100 sm:text-base">{video.title}</h3>
          <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-slate-400">{video.description}</p>
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {video.categories.slice(0, 3).map((category) => (
              <span key={category} className="rounded-full border border-indigo-400/15 bg-indigo-500/10 px-2.5 py-1 text-[10px] font-bold text-indigo-200">{category}</span>
            ))}
            {video.durationSeconds && <span className="ml-auto text-[11px] font-semibold text-slate-500">{Math.floor(video.durationSeconds / 60)}:{String(video.durationSeconds % 60).padStart(2, "0")}</span>}
          </div>
        </div>
      </Link>
    </article>
  );
}
