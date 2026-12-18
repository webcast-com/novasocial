import Link from "next/link";
import CuratedVideoCard from "@/components/discover/CuratedVideoCard";
import type { DiscoverCategory } from "@/lib/discover/catalog";
import { breadcrumbListJsonLd, serializeJsonLd } from "@/lib/seo/jsonld";

export default function CuratedCategoryPage({ category }: { category: DiscoverCategory }) {
  const description = `Browse ${category.videos.length} curated ${category.name} video ${category.videos.length === 1 ? "page" : "pages"}. Video previews and playback are age-gated.`;
  const breadcrumbJsonLd = breadcrumbListJsonLd([
    { name: "Home", path: "/" },
    { name: "Discover", path: "/discover/" },
    { name: `${category.name} videos`, path: `/discover/category/${category.slug}/` },
  ]);
  return (
    <main className="mx-auto w-full max-w-6xl space-y-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd({ "@context": "https://schema.org", ...breadcrumbJsonLd }) }} />
      <Link href="/discover/" className="inline-flex items-center gap-2 rounded-lg py-2 text-sm font-bold text-slate-400 transition hover:text-white">← All Discover videos</Link>
      <header className="rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-indigo-950/70 via-slate-950 to-slate-950 p-5 sm:p-7">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Curated category</p>
        <h1 className="mt-1 text-2xl font-black text-white sm:text-3xl">{category.name} videos</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-300">{description}</p>
        <p className="mt-3 text-xs font-bold text-slate-400">{category.videos.length.toLocaleString()} {category.videos.length === 1 ? "video page" : "video pages"}</p>
      </header>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3 2xl:grid-cols-4">
        {category.videos.map((video) => <CuratedVideoCard key={video.slug} video={video} />)}
      </div>
      <nav aria-label="Related Discover sections" className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-4 text-sm">
        <Link href="/discover/" className="font-semibold text-slate-300 hover:text-white">All Discover videos</Link>
        <Link href="/discover/pornstars/" className="font-semibold text-indigo-200 hover:text-white">Browse performer profiles</Link>
      </nav>
    </main>
  );
}
