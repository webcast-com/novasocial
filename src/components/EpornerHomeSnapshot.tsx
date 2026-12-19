import Link from "next/link";
import EpornerLiveVideoGrid from "@/components/EpornerLiveVideoGrid";
import { externalCategoryPath } from "@/lib/eporner/static-routes";
import { serializeJsonLd } from "@/lib/seo/jsonld";
import { siteUrlForPath } from "@/lib/seo/metadata";
import type { StaticCategory } from "@/lib/eporner/server-catalog";
import type { EpornerVideo } from "@/lib/eporner/types";

export default function EpornerHomeSnapshot({ videos, categories }: { videos: EpornerVideo[]; categories: StaticCategory[] }) {
  const itemList = videos.length ? {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Validated external catalog snapshot",
    numberOfItems: videos.length,
    itemListElement: videos.map((video, index) => ({ "@type": "ListItem", position: index + 1, url: siteUrlForPath(`/discover/external/video/${video.id}/`), name: video.title })),
  } : null;
  return (
    <section data-static-home-catalog className="mt-10 space-y-5 border-t border-slate-800 pt-8">
      {itemList && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(itemList) }} />}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Third-party catalog · separate from member posts</p><h2 className="mt-1 text-2xl font-black text-white">External video snapshot</h2><p className="mt-1 text-sm text-slate-400">Validated listings captured at build time. Previews and playback require 18+ confirmation.</p></div>
        <Link href="/discover/external/category/" className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-indigo-200">Browse categories</Link>
      </div>
      {categories.length > 0 && <nav aria-label="External catalog categories" className="flex flex-wrap gap-2">{categories.slice(0, 24).map((category) => <Link key={category.slug} href={externalCategoryPath(category.slug)} className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-indigo-400/50">{category.name}</Link>)}</nav>}
      <EpornerLiveVideoGrid initialVideos={videos} limit={12} />
    </section>
  );
}
