import Link from "next/link";
import { Play, Search } from "lucide-react";
import { AgeGatedImage } from "@/components/discover/AgeGatedMedia";
import { slugifyCategory, type DiscoverVideo } from "@/lib/discover/catalog";

function formatDuration(seconds?: number): string {
  if (!seconds) return "—";
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
}

export default function CuratedVideoCard({ video }: { video: DiscoverVideo }) {
  const relatedCategory = video.categories.find((category) => category.trim());
  return (
    <article className="eporner-video-card relative min-w-0">
      <Link
        href={`/discover/video/${video.slug}/`}
        aria-label={`Open details for ${video.title}`}
        className="block rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
      >
        <div className="relative isolate aspect-video overflow-hidden rounded-xl bg-slate-900 shadow-[0_5px_20px_rgba(0,0,0,0.12)]">
          <AgeGatedImage
            src={video.thumbnailUrl}
            alt=""
            className="eporner-video-card-image absolute inset-0 z-0 h-full w-full object-cover"
            fallback={(
              <span className="flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_center,#342a35,#1b1920)] text-slate-400" aria-label="Video preview hidden until age confirmation">
                <Play className="h-7 w-7" aria-hidden="true" />
              </span>
            )}
          />
          <span
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 bottom-0 top-[40%] z-[1] bg-gradient-to-b from-transparent to-black/60"
          />
          <span
            aria-hidden="true"
            className="eporner-video-card-play pointer-events-none absolute inset-0 z-[2] flex items-center justify-center bg-black/10"
          >
            <span className="rounded-full bg-black/60 p-3 text-white backdrop-blur-sm">
              <Play className="h-5 w-5 fill-current" />
            </span>
          </span>
          <span className="absolute bottom-2 right-2 z-[3] rounded-md bg-black/75 px-2 py-1 text-[10px] font-bold text-white backdrop-blur-sm">
            {formatDuration(video.durationSeconds)}
          </span>
        </div>
        <div className="px-0.5 pb-1 pt-3">
          <h3
            title={video.title}
            className="line-clamp-2 min-h-[2.9em] text-xs font-semibold leading-[1.45] tracking-normal text-slate-100"
          >
            {video.title}
          </h3>
        </div>
      </Link>

      {relatedCategory && (
        <Link
          href={`/discover/category/${slugifyCategory(relatedCategory)}/`}
          aria-label={`Find more videos like ${video.title}`}
          className="inline-flex min-h-7 items-center gap-1.5 px-0.5 text-[10px] text-rose-300/80 transition hover:text-rose-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
        >
          <Search className="h-3 w-3" aria-hidden="true" />
          <span>More like this</span>
        </Link>
      )}
    </article>
  );
}
