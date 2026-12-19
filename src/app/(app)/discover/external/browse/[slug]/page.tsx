import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import EpornerStaticVideoGrid from "@/components/EpornerStaticVideoGrid";
import { getStaticCatalog, getStaticCategory } from "@/lib/eporner/server-catalog";
import { browsePath, externalCategoryPath } from "@/lib/eporner/static-routes";
import { serializeJsonLd } from "@/lib/seo/jsonld";
import { brandedSeoTitle, languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

type BrowseProps = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return getStaticCatalog().categories.map((category) => ({ slug: category.slug }));
}

export async function generateMetadata({ params }: BrowseProps): Promise<Metadata> {
  const { slug } = await params;
  const category = getStaticCategory(slug);
  if (!category) return {};
  const path = browsePath(category.slug);
  const title = brandedSeoTitle(`Browse ${category.name} external listings (18+)`, "VibePulse", "Browse external catalog listings (18+) | VibePulse");
  const description = `Browse the validated static ${category.name} snapshot and open live category results. Previews and playback require age confirmation.`;
  return { title: { absolute: title }, description, openGraph: { url: siteUrlForPath(path), title, description }, alternates: { canonical: path, languages: languageAlternates(path) }, robots: { index: true, follow: true }, other: { rating: "RTA-5042-1996-1400-1577-RTA" } };
}

export default async function ExternalBrowseCategoryPage({ params }: BrowseProps) {
  const { slug } = await params;
  const category = getStaticCategory(slug);
  if (!category) notFound();
  const videos = category.pages.find((page) => page.page === 1)?.videos ?? [];
  const path = browsePath(category.slug);
  const itemList = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `Browse ${category.name} listings`,
    url: siteUrlForPath(path),
    mainEntity: { "@type": "ItemList", numberOfItems: videos.length, itemListElement: videos.map((video, index) => ({ "@type": "ListItem", position: index + 1, url: siteUrlForPath(`/discover/external/video/${video.id}/`), name: video.title })) },
  };
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(itemList) }} />
      <header><p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">External catalog browser · 18+</p><h1 className="mt-1 text-2xl font-black text-white sm:text-3xl">Browse {category.name}</h1><p className="mt-2 text-sm text-slate-400">A static view of the same validated data used by the category and video pages.</p></header>
      <div className="flex flex-wrap gap-3"><Link href={externalCategoryPath(category.slug)} className="rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-200">Open category pages</Link><Link href="/discover/external/browse/" className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-300">All browse topics</Link></div>
      <EpornerStaticVideoGrid videos={videos} heading={`${category.name} snapshot`} />
    </div>
  );
}
