import Link from "next/link";
import { ExternalLink } from "lucide-react";
import EpornerStaticVideoGrid from "@/components/EpornerStaticVideoGrid";
import { browsePath } from "@/lib/eporner/static-routes";
import { serializeJsonLd } from "@/lib/seo/jsonld";
import { siteUrlForPath } from "@/lib/seo/metadata";
import type { StaticPerformerProfile } from "@/lib/eporner/server-catalog";
import type { EpornerPornstar } from "@/lib/eporner/types";

export default function EpornerStaticPerformerSnapshot({
  performer,
  profile,
}: {
  performer: EpornerPornstar;
  profile?: StaticPerformerProfile;
}) {
  const listings = profile?.listings ?? [];
  const itemList = listings.length ? {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `${performer.name} exact-ID listings`,
    numberOfItems: listings.length,
    itemListElement: listings.map((video, index) => ({
      "@type": "ListItem",
      position: index + 1,
      url: siteUrlForPath(`/discover/external/video/${video.id}/`),
      name: video.title,
    })),
  } : null;
  return (
    <section data-static-performer-profile className="space-y-4 rounded-3xl border border-slate-800 bg-slate-900/35 p-4 sm:p-5">
      {itemList && <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(itemList) }} />}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Build-time profile snapshot</p>
          <h2 className="mt-1 text-xl font-black text-white">Exact-ID listings for {performer.name}</h2>
          <p className="mt-1 text-sm text-slate-400">{performer.videos.toLocaleString()} videos and {performer.photos.toLocaleString()} photo sets reported by the source directory</p>
        </div>
        <a href={performer.url} target="_blank" rel="noreferrer nofollow" className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-indigo-200">Source profile <ExternalLink className="h-3.5 w-3.5" /></a>
      </div>
      <p className="text-xs leading-relaxed text-slate-500">Only listings whose provider performer ID exactly matches {performer.id} are included. Photo counts are metadata, not links to an official album.</p>
      <EpornerStaticVideoGrid videos={listings} heading="Validated performer listings" emptyMessage="No exact-ID listings were captured for this profile; the live profile below can still search the source catalog." />
      {Boolean(profile?.topics.length) && <nav aria-label="Recurring catalog topics" className="flex flex-wrap gap-2">{profile!.topics.map((topic) => <Link key={topic.name} href={topic.slug ? browsePath(topic.slug) : `/discover/?q=${encodeURIComponent(topic.name)}`} className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-indigo-200">{topic.name} · {topic.count}</Link>)}</nav>}
    </section>
  );
}
