import Link from "next/link";
import { ArrowLeft, CalendarDays, Clock, ExternalLink, Eye, ShieldAlert } from "lucide-react";
import { AgeGatedPlayer, AgeGatedThumbnail } from "@/components/discover/AgeGatedMedia";
import { epornerCategoryHref } from "@/lib/eporner/category-catalog";
import { epornerPerformerHref } from "@/lib/eporner/performer-catalog";
import { getStaticCatalog } from "@/lib/eporner/server-catalog";
import { externalVideoPath, keywordPath, legacyVideoPath } from "@/lib/eporner/static-routes";
import { breadcrumbListJsonLd, serializeJsonLd } from "@/lib/seo/jsonld";
import { siteUrlForPath } from "@/lib/seo/metadata";
import type { EpornerVideo } from "@/lib/eporner/types";

export default function EpornerStaticVideo({ video }: { video: EpornerVideo }) {
  const path = externalVideoPath(video.id);
  const canonical = siteUrlForPath(path);
  const categories = video.categories ?? [];
  const topics = getStaticCatalog().keywordPages.filter((page) => page.videos.some((item) => item.id === video.id));
  const performers = video.pornstars ?? [];
  const description = `${video.title}. External adult video; playback and previews require age confirmation.`;
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "VideoObject",
        name: video.title,
        description,
        // Real provider thumbnail for crawler metadata; user-visible previews stay age-gated.
        thumbnailUrl: [video.default_thumb?.src || siteUrlForPath("/discover-preview-gated.svg")],
        ...(Number.isFinite(Date.parse(video.added)) ? { uploadDate: new Date(video.added).toISOString() } : {}),
        ...(video.length_sec > 0 ? { duration: `PT${Math.floor(video.length_sec)}S` } : {}),
        embedUrl: video.embed,
        contentUrl: video.url,
        isFamilyFriendly: false,
        ...(categories.length ? { genre: categories.map((category) => category.name) } : {}),
        mainEntityOfPage: canonical,
      },
      breadcrumbListJsonLd([
        { name: "Home", path: "/" },
        { name: "Discover", path: "/discover/" },
        { name: "External videos", path: "/discover/external/category/" },
        { name: video.title, path },
      ]),
    ],
  };
  return (
    <article className="mx-auto w-full max-w-6xl space-y-6" data-static-video-page>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }} />
      <nav aria-label="Discover navigation" className="flex flex-wrap items-center justify-between gap-3">
        <Link href="/discover/" className="inline-flex items-center gap-2 text-sm font-bold text-slate-400 hover:text-white"><ArrowLeft className="h-4 w-4" /> Back to Discover</Link>
        <Link href={legacyVideoPath(video.id)} className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-indigo-200">Interactive compatibility view</Link>
      </nav>
      <header className="space-y-3">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">External video · 18+</p>
        <h1 className="text-2xl font-black leading-tight text-white sm:text-4xl">{video.title}</h1>
        <p className="max-w-4xl text-sm leading-relaxed text-slate-300">{description}</p>
      </header>
      <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(240px,1fr)]">
        <div className="relative aspect-video overflow-hidden rounded-3xl border border-indigo-400/20 bg-black"><AgeGatedPlayer playerUrl={video.embed} title={video.title} /></div>
        <div className="space-y-4">
          <div className="relative aspect-video overflow-hidden rounded-2xl border border-slate-800 bg-slate-900"><AgeGatedThumbnail src={video.default_thumb?.src ?? ""} alt={`${video.title} preview`} className="h-full w-full" /></div>
          <div className="rounded-2xl border border-rose-500/20 bg-rose-950/20 p-4 text-sm text-rose-100"><ShieldAlert className="mb-2 h-5 w-5" /><p className="font-bold">18+ playback gate</p><p className="mt-1 text-xs leading-relaxed text-slate-400">The player and real preview image are not requested until you confirm your age.</p></div>
        </div>
      </div>
      {performers.length > 0 && <nav aria-label="Featured performers" className="flex flex-wrap gap-2">{performers.map((performer) => <Link key={performer.id} href={epornerPerformerHref(performer)} className="rounded-full border border-indigo-400/20 bg-indigo-500/10 px-3 py-1.5 text-xs font-semibold text-indigo-100">{performer.name}</Link>)}</nav>}
      {categories.length + topics.length > 0 && <nav aria-label="Video categories" className="flex flex-wrap gap-2">{topics.map((topic) => <Link key={topic.slug} href={keywordPath(topic.slug)} className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300">{topic.name}</Link>)}{categories.map((category) => <Link key={category.id} href={epornerCategoryHref(category)} className="rounded-full border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-300">{category.name}</Link>)}</nav>}
      <section aria-label="Listing information" className="rounded-2xl border border-slate-800 bg-slate-900/45 p-4 sm:p-5">
        <h2 className="text-sm font-extrabold text-white">Listing information</h2>
        <dl className="mt-3 grid gap-3 text-xs sm:grid-cols-3">
          <div><dt className="text-slate-500">Views</dt><dd className="mt-1 flex items-center gap-1.5 font-semibold text-slate-300"><Eye className="h-3.5 w-3.5" />{video.views.toLocaleString()}</dd></div>
          <div><dt className="text-slate-500">Duration</dt><dd className="mt-1 flex items-center gap-1.5 font-semibold text-slate-300"><Clock className="h-3.5 w-3.5" />{video.length_min || "Not provided"}</dd></div>
          <div><dt className="text-slate-500">Added</dt><dd className="mt-1 flex items-center gap-1.5 font-semibold text-slate-300"><CalendarDays className="h-3.5 w-3.5" />{video.added}</dd></div>
        </dl>
        <p className="mt-4 break-all text-[11px] text-slate-500">Video ID: {video.id}</p>
        <a href={video.url} target="_blank" rel="noreferrer nofollow" className="mt-4 inline-flex items-center gap-1.5 rounded-xl border border-indigo-400/20 bg-indigo-500/10 px-3 py-2 text-xs font-bold text-indigo-200">Open on Eporner <ExternalLink className="h-3.5 w-3.5" /></a>
      </section>
      <p className="text-xs leading-relaxed text-slate-500">External metadata is supplied by Eporner. VibePulse does not host or moderate the source media. The permanent ID route is the static counterpart of the reference watch page; the existing query URL remains available for live fallback.</p>
    </article>
  );
}
