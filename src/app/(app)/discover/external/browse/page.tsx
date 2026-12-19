import type { Metadata } from "next";
import Link from "next/link";
import EpornerStaticVideoGrid from "@/components/EpornerStaticVideoGrid";
import { getStaticCatalog } from "@/lib/eporner/server-catalog";
import { browsePath, externalCategoryPath } from "@/lib/eporner/static-routes";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  title: { absolute: "Browse External Video Catalog and Categories (18+) | VibePulse" },
  description: "Browse validated external catalog snapshots by category. Previews and playback require age confirmation.",
  openGraph: { url: siteUrlForPath("/discover/external/browse/") },
  alternates: { canonical: "/discover/external/browse/", languages: languageAlternates("/discover/external/browse/") },
  robots: { index: true, follow: true },
  other: { rating: "RTA-5042-1996-1400-1577-RTA" },
};

export default function ExternalBrowseIndexPage() {
  const catalog = getStaticCatalog();
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <header><p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">External catalog · 18+</p><h1 className="mt-1 text-2xl font-black text-white sm:text-3xl">Browse every snapshot listing</h1><p className="mt-2 max-w-3xl text-sm text-slate-400">Static category documents and a validated build-time sample. The interactive Discover browser remains available for live search.</p></header>
      <nav aria-label="Browse categories" className="flex flex-wrap gap-2">{catalog.categories.map((category) => <Link key={category.slug} href={browsePath(category.slug)} className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-indigo-200">{category.name}</Link>)}</nav>
      <EpornerStaticVideoGrid videos={catalog.homeListings} limit={24} heading="Snapshot starting points" />
      <Link href={catalog.categories.length ? externalCategoryPath(catalog.categories[0].slug) : "/discover/external/category/"} className="text-xs font-bold text-indigo-200">Open the category index</Link>
    </div>
  );
}
