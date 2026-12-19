import Link from "next/link";
import { ArrowLeft, ExternalLink, Film } from "lucide-react";
import { AgeGatedPlayer } from "@/components/discover/AgeGatedMedia";
import CuratedVideoCard from "@/components/discover/CuratedVideoCard";
import { getDiscoverVideos, slugifyCategory, type DiscoverVideo } from "@/lib/discover/catalog";
import { breadcrumbListJsonLd, getSiteUrl, serializeJsonLd } from "@/lib/seo/jsonld";

export default function CuratedVideoPage({ video }: { video: DiscoverVideo }) {
  const allVideos = getDiscoverVideos();
  const categorySlugSet = new Set(video.categories.map(slugifyCategory));
  const relatedVideos = allVideos.filter((candidate) =>
    candidate.slug !== video.slug && candidate.categories.some((category) => categorySlugSet.has(slugifyCategory(category)))
  ).slice(0, 4);
  const siteUrl = getSiteUrl();
  const canonicalUrl = `${siteUrl}/discover/video/${video.slug}/`;
  const breadcrumbs = [
    { name: "Home", path: "/" },
    { name: "Discover", path: "/discover/" },
    ...(video.categories[0] ? [{ name: video.categories[0], path: `/discover/category/${slugifyCategory(video.categories[0])}/` }] : []),
    { name: video.title, path: `/discover/video/${video.slug}/` },
  ];
  const jsonLd = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "VideoObject",
        name: video.title,
        description: video.description,
        // Keep real preview images behind consent; crawlers receive a neutral gated placeholder.
        thumbnailUrl: [`${siteUrl}/discover-preview-gated.svg`],
        uploadDate: new Date(video.publishedAt).toISOString(),
        ...(video.durationSeconds ? { duration: `PT${video.durationSeconds}S` } : {}),
        ...(video.playerUrl ? { embedUrl: video.playerUrl } : {}),
        contentUrl: video.sourceUrl,
        isFamilyFriendly: false,
        genre: video.categories,
        keywords: video.tags.join(", "),
        mainEntityOfPage: canonicalUrl,
      },
      breadcrumbListJsonLd(breadcrumbs),
    ],
  };

  return (
    <article className="mx-auto w-full max-w-6xl space-y-6">
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <Link href="/discover/" className="inline-flex items-center gap-2 rounded-lg py-2 text-sm font-bold text-slate-400 transition hover:text-white">
        <ArrowLeft className="h-4 w-4" /> Back to Discover
      </Link>

      <header className="space-y-3">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Curated video · 18+</p>
        <h1 className="text-2xl font-black leading-tight text-white sm:text-4xl">{video.title}</h1>
        <p className="max-w-4xl text-sm leading-relaxed text-slate-300">{video.description}</p>
        <nav aria-label="Video categories" className="flex flex-wrap gap-2">
          {video.categories.map((category) => (
            <Link key={category} href={`/discover/category/${slugifyCategory(category)}/`} className="rounded-full border border-indigo-400/20 bg-indigo-500/10 px-3 py-1.5 text-xs font-bold text-indigo-200 hover:bg-indigo-500/20">{category}</Link>
          ))}
        </nav>
      </header>

      <section aria-label="Video player" className="overflow-hidden rounded-3xl border border-indigo-400/20 bg-black shadow-2xl shadow-black/30">
        {video.playerUrl ? (
          <div className="relative aspect-video w-full"><AgeGatedPlayer playerUrl={video.playerUrl} title={video.title} /></div>
        ) : (
          <div className="flex min-h-44 items-center gap-3 p-5 text-sm text-slate-300"><Film className="h-6 w-6 text-slate-500" /> This listing has no embedded player. Visit the attributed source to view it.</div>
        )}
      </section>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-2xl border border-slate-800 bg-slate-900/55 px-4 py-3 text-xs font-semibold text-slate-300">
        <span>{new Date(video.publishedAt).toLocaleDateString("en", { dateStyle: "medium", timeZone: "UTC" })}</span>
        {video.durationSeconds && <span>{Math.floor(video.durationSeconds / 60)}:{String(video.durationSeconds % 60).padStart(2, "0")} duration</span>}
        <span>Source: {video.sourceName}</span>
        <a href={video.sourceUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-indigo-200 hover:text-white">Visit source <ExternalLink className="h-3.5 w-3.5" /></a>
      </div>

      {video.tags.length > 0 && <p className="text-xs text-slate-500">Tags: {video.tags.join(" · ")}</p>}

      {relatedVideos.length > 0 && (
        <section className="space-y-4" aria-labelledby="related-curated-videos">
          <div>
            <h2 id="related-curated-videos" className="text-xl font-black text-white">Related curated videos</h2>
            <p className="mt-1 text-sm text-slate-400">More site catalog pages in related categories.</p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 md:grid-cols-3 lg:grid-cols-4">
            {relatedVideos.map((related) => <CuratedVideoCard key={related.slug} video={related} />)}
          </div>
        </section>
      )}
      <nav aria-label="Related Discover sections" className="flex flex-wrap items-center gap-3 border-t border-slate-800 pt-4 text-sm">
        <Link href="/discover/" className="font-semibold text-slate-300 hover:text-white">All Discover videos</Link>
        <Link href="/discover/pornstars/" className="font-semibold text-indigo-200 hover:text-white">Browse performer profiles</Link>
      </nav>
    </article>
  );
}
