import Link from "next/link";
import EpornerHomePerformers from "@/components/EpornerHomePerformers";
import EpornerLiveVideoGrid from "@/components/EpornerLiveVideoGrid";
import KeywordSurpriseButton from "@/components/KeywordSurpriseButton";
import { externalCategoryPath, keywordPath, sortPath } from "@/lib/eporner/static-routes";
import { serializeJsonLd } from "@/lib/seo/jsonld";
import { siteUrlForPath } from "@/lib/seo/metadata";
import type { StaticCategory, StaticKeywordPage } from "@/lib/eporner/server-catalog";
import type { EpornerPornstar, EpornerSearchOrder, EpornerVideo } from "@/lib/eporner/types";

export default function EpornerHomeSnapshot({ videos, categories, performers, keywordPages, sorts }: { videos: EpornerVideo[]; categories: StaticCategory[]; performers: EpornerPornstar[]; keywordPages: StaticKeywordPage[]; sorts: Array<{ value: EpornerSearchOrder; label: string }> }) {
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
      <h2 className="text-2xl font-black text-white">XXX videos</h2>
      <Link href="/discover/external/category/" className="inline-flex w-fit rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-indigo-200">Browse categories</Link>
      {categories.length > 0 && <nav aria-label="External catalog categories" className="flex flex-wrap gap-2">{categories.slice(0, 24).map((category) => (
        <Link key={category.slug} href={externalCategoryPath(category.slug)} className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-indigo-400/50">
          {category.name}
          {category.totalCount > 0 && <span className="ml-1.5 text-[10px] font-black text-indigo-300">{category.totalCount.toLocaleString("en")}</span>}
        </Link>
      ))}</nav>}
      <EpornerLiveVideoGrid initialVideos={videos} limit={12} />
      {performers.length > 0 && (
        <>
          <div className="flex flex-wrap items-end justify-between gap-3">
            <h2 className="text-2xl font-black text-white">Pornstars</h2>
            <Link href="/discover/pornstars/" className="inline-flex w-fit rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-indigo-200">View all</Link>
          </div>
          <EpornerHomePerformers performers={performers} />
        </>
      )}
      {keywordPages.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-2xl font-black text-white">Trending keywords</h2>
            <KeywordSurpriseButton slugs={keywordPages.map((page) => page.slug)} />
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
            {keywordPages.slice(0, 24).map((page) => (
              <Link key={page.slug} href={keywordPath(page.slug)} className="flex min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-xs font-bold text-slate-200 transition hover:border-indigo-400/50">
                <span className="truncate">{page.name}</span>
                {page.totalCount > 0 && (
                  <span className="shrink-0 rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[10px] font-black text-indigo-300">{page.totalCount.toLocaleString("en")} videos</span>
                )}
              </Link>
            ))}
          </div>
        </>
      )}
      {sorts.length > 0 && (
        <>
          <h2 className="text-2xl font-black text-white">Browse by sort</h2>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-7">
            {sorts.map((order) => (
              <Link key={order.value} href={sortPath(order.value)} className="flex items-center justify-center rounded-xl border border-slate-700 bg-slate-900 px-3 py-2.5 text-center text-xs font-bold text-slate-200 transition hover:border-indigo-400/50">
                {order.label}
              </Link>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
