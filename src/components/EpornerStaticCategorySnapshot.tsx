import Link from "next/link";
import { ExternalLink } from "lucide-react";
import EpornerStaticVideoGrid from "@/components/EpornerStaticVideoGrid";
import { externalCategoryPath } from "@/lib/eporner/static-routes";
import { serializeJsonLd } from "@/lib/seo/jsonld";
import { siteUrlForPath } from "@/lib/seo/metadata";
import type { StaticCategory } from "@/lib/eporner/server-catalog";
import type { EpornerVideo } from "@/lib/eporner/types";

export default function EpornerStaticCategorySnapshot({
  category,
  page,
  videos,
  pageCount,
  totalCount,
  showLiveLink = false,
  jsonLdOnly = false,
}: {
  category: StaticCategory;
  page: number;
  videos: EpornerVideo[];
  pageCount: number;
  totalCount: number;
  showLiveLink?: boolean;
  /** Keep SEO structured data without duplicating a static grid above a live browser. */
  jsonLdOnly?: boolean;
}) {
  const canonicalPath = externalCategoryPath(category.slug, page);
  const canonical = siteUrlForPath(canonicalPath);
  const itemList = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `${category.name} external videos${page > 1 ? ` — page ${page}` : ""}`,
    url: canonical,
    numberOfItems: videos.length,
    itemListElement: videos.map((video, index) => ({
      "@type": "ListItem",
      position: (page - 1) * 60 + index + 1,
      url: siteUrlForPath(`/discover/external/video/${video.id}/`),
      name: video.title,
    })),
  };
  if (jsonLdOnly) {
    return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(itemList) }} />;
  }
  const liveQuery = `/discover/external/category/${category.slug}/?page=${page}&order=most-popular`;
  return (
    <section data-static-category-page className="space-y-4">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(itemList) }} />
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-500">Static category document</p>
          <h2 className="mt-1 text-xl font-black text-white">{category.name}{page > 1 ? ` — page ${page}` : ""}</h2>
          <p className="mt-1 text-sm text-slate-400">{totalCount.toLocaleString()} source results · {videos.length} validated listings baked into this page</p>
        </div>
        {showLiveLink && <Link href={liveQuery} className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-indigo-200 hover:border-indigo-400/50">Open live category <ExternalLink className="h-3.5 w-3.5" /></Link>}
      </div>
      <EpornerStaticVideoGrid videos={videos} heading={page > 1 ? `Continuation page ${page}` : "Build-time category listings"} />
      {pageCount > 1 && (
        <nav aria-label={`${category.name} static pages`} className="flex flex-wrap gap-2">
          {category.pages.map((row) => row.page).map((number) => number === page
            ? <span key={number} aria-current="page" className="rounded-lg border border-indigo-400/40 bg-indigo-500/10 px-3 py-1.5 text-xs font-bold text-indigo-100">{number}</span>
            : <Link key={number} href={externalCategoryPath(category.slug, number)} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-300 hover:border-indigo-400/50">{number}</Link>)}
        </nav>
      )}
      <p className="text-xs text-slate-500">Titles and counts come from the external catalog. Previews and playback remain age-gated; continuation pages are generated only for validated fetched pages.</p>
    </section>
  );
}
