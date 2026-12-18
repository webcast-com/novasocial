import Link from "next/link";
import { ArrowRight, Film } from "lucide-react";
import CuratedVideoCard from "@/components/discover/CuratedVideoCard";
import { getDiscoverCategories, getDiscoverVideos } from "@/lib/discover/catalog";
import { breadcrumbListJsonLd, serializeJsonLd } from "@/lib/seo/jsonld";

export default function CuratedDiscoverIndex() {
  const videos = getDiscoverVideos();
  const categories = getDiscoverCategories();
  return (
    <section aria-labelledby="curated-discover-heading" className="space-y-5">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd({ "@context": "https://schema.org", ...breadcrumbListJsonLd([
        { name: "Home", path: "/" },
        { name: "Discover", path: "/discover/" },
      ]) }) }} />
      <div className="rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-indigo-950/70 via-slate-950 to-slate-950 p-5 sm:p-7">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">VibePulse catalog</p>
        <h1 id="curated-discover-heading" className="mt-1 text-2xl font-black text-white sm:text-3xl">Discover videos</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">Browse video pages curated for this site. Titles, descriptions, and categories are available for discovery; previews and playback remain behind age confirmation.</p>
      </div>

      {categories.length > 0 && (
        <nav aria-label="Curated video categories" className="flex flex-wrap gap-2">
          {categories.map((category) => (
            <Link key={category.slug} href={`/discover/category/${category.slug}/`} className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:border-indigo-400/50 hover:text-white">
              {category.name}<span className="text-slate-500">{category.videos.length}</span>
            </Link>
          ))}
        </nav>
      )}

      {videos.length > 0 ? (
        <>
          <div className="flex items-end justify-between gap-4">
            <div>
              <h2 className="text-xl font-black text-white">Curated library</h2>
              <p className="mt-1 text-sm text-slate-400">{videos.length.toLocaleString()} video {videos.length === 1 ? "page" : "pages"} in this catalog.</p>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3 2xl:grid-cols-4">
            {videos.map((video) => <CuratedVideoCard key={video.slug} video={video} />)}
          </div>
        </>
      ) : (
        <div className="flex items-center gap-3 rounded-2xl border border-dashed border-slate-700 bg-slate-900/40 p-4 text-sm text-slate-400">
          <Film className="h-5 w-5 shrink-0 text-slate-500" />
          <p>The site-owned catalog is ready for curated listings. Browse the external catalog below in the meantime.</p>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-800 pt-5">
        <div>
          <h2 className="text-lg font-black text-white">Browse external catalog</h2>
          <p className="mt-1 text-sm text-slate-400">Separate listings supplied by Eporner.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href="/discover/pornstars/" className="inline-flex items-center gap-2 rounded-xl border border-indigo-400/25 bg-indigo-500/10 px-3.5 py-2.5 text-xs font-bold text-indigo-100 hover:bg-indigo-500/20">Browse performers</Link>
          <a href="#external-catalog" className="inline-flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-xs font-bold text-slate-200 hover:border-indigo-400/50 hover:text-white">Jump to external catalog <ArrowRight className="h-3.5 w-3.5" /></a>
        </div>
      </div>
    </section>
  );
}
