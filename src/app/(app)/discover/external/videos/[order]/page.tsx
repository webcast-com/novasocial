import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import EpornerStaticVideoGrid from "@/components/EpornerStaticVideoGrid";
import { getStaticCatalog } from "@/lib/eporner/server-catalog";
import { sortPath, STATIC_SORT_ORDERS } from "@/lib/eporner/static-routes";
import { serializeJsonLd } from "@/lib/seo/jsonld";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

type SortProps = { params: Promise<{ order: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return STATIC_SORT_ORDERS.map((order) => ({ order: order.value }));
}

function orderFor(value: string) {
  return STATIC_SORT_ORDERS.find((order) => order.value === value);
}

export async function generateMetadata({ params }: SortProps): Promise<Metadata> {
  const { order: value } = await params;
  const order = orderFor(value);
  if (!order) return {};
  const path = sortPath(order.value);
  const title = `${order.label} external videos (18+) | VibePulse`;
  const description = `${order.label} external catalog listings from the validated build snapshot. Live results are available through Discover; previews and playback require age confirmation.`;
  return { title: { absolute: title }, description, openGraph: { url: siteUrlForPath(path), title, description }, alternates: { canonical: path, languages: languageAlternates(path) }, robots: { index: true, follow: true }, other: { rating: "RTA-5042-1996-1400-1577-RTA" } };
}

export default async function ExternalSortPage({ params }: SortProps) {
  const { order: value } = await params;
  const order = orderFor(value);
  if (!order) notFound();
  const videos = getStaticCatalog().sorts[order.value] ?? [];
  const path = sortPath(order.value);
  const itemList = {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: `${order.label} external videos`,
    url: siteUrlForPath(path),
    ...(videos.length ? { mainEntity: { "@type": "ItemList", numberOfItems: videos.length, itemListElement: videos.map((video, index) => ({ "@type": "ListItem", position: index + 1, url: siteUrlForPath(`/discover/external/video/${video.id}/`), name: video.title })) } } : {}),
  };
  return (
    <div className="mx-auto w-full max-w-6xl space-y-5">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(itemList) }} />
      <header><p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">External video collection · 18+</p><h1 className="mt-1 text-2xl font-black text-white sm:text-3xl">{order.label}</h1><p className="mt-2 max-w-3xl text-sm text-slate-400">Ranked from validated snapshot fields when live data is unavailable. No result is invented for an unavailable sort.</p></header>
      <nav aria-label="External video collections" className="flex flex-wrap gap-2">{STATIC_SORT_ORDERS.map((item) => <Link key={item.value} href={sortPath(item.value)} aria-current={item.value === order.value ? "page" : undefined} className="rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-bold text-slate-300">{item.label}</Link>)}</nav>
      <Link href={`/discover/?order=${order.value}`} className="inline-block rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-200">Open live sorted results</Link>
      <EpornerStaticVideoGrid videos={videos} heading={`${order.label} snapshot`} emptyMessage="This sort was unavailable in the snapshot. Use the live sorted-results link above." />
    </div>
  );
}
