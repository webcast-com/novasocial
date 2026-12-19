import type { Metadata } from "next";
import { notFound } from "next/navigation";
import EpornerPornstarProfile from "@/components/EpornerPornstarProfile";
import EpornerStaticPerformerSnapshot from "@/components/EpornerStaticPerformerSnapshot";
import { epornerPerformerPath, getEpornerPerformers, getEpornerPerformerById } from "@/lib/eporner/performer-catalog";
import { getStaticCatalog, getStaticPerformer, getStaticPerformerProfile } from "@/lib/eporner/server-catalog";
import { breadcrumbListJsonLd, serializeJsonLd } from "@/lib/seo/jsonld";
import { brandedSeoTitle, languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

type PerformerPageProps = { params: Promise<{ id: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  const performers = getStaticCatalog().performers.length ? getStaticCatalog().performers : getEpornerPerformers();
  return performers.map((performer) => ({ id: String(performer.id) }));
}

export async function generateMetadata({ params }: PerformerPageProps): Promise<Metadata> {
  const { id } = await params;
  const performer = getStaticPerformer(id) ?? getEpornerPerformerById(id);
  if (!performer) return {};
  const path = epornerPerformerPath(performer.id);
  const title = brandedSeoTitle(
    `${performer.name} performer profile and videos (18+)`,
    "VibePulse",
    "Performer Profile Pages and Videos (18+) | VibePulse",
  );
  const listedCounts = [
    `${performer.videos.toLocaleString()} videos`,
    `${performer.photos.toLocaleString()} photos`,
  ].join(" and ");
  const description = `${performer.name} performer profile: ${listedCounts} listed by Eporner. Video playback and previews are age-gated.`;
  return {
    title: { absolute: title },
    description,
    openGraph: { url: siteUrlForPath(path), title, description },
    alternates: { canonical: path, languages: languageAlternates(path) },
    robots: { index: true, follow: true },
    other: { rating: "RTA-5042-1996-1400-1577-RTA" },
  };
}

export default async function PermanentPerformerProfilePage({ params }: PerformerPageProps) {
  const { id } = await params;
  const performer = getStaticPerformer(id) ?? getEpornerPerformerById(id);
  if (!performer) notFound();
  const path = epornerPerformerPath(performer.id);
  const canonicalUrl = siteUrlForPath(path);
  const description = `${performer.name} performer profile: ${performer.videos.toLocaleString()} videos and ${performer.photos.toLocaleString()} photos listed by Eporner. Video playback and previews are age-gated.`;
  const structuredData = serializeJsonLd({
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Person",
        name: performer.name,
        gender: performer.gender,
        description,
        url: canonicalUrl,
        sameAs: [performer.url],
      },
      breadcrumbListJsonLd([
        { name: "Home", path: "/" },
        { name: "Discover", path: "/discover/" },
        { name: "Performers", path: "/discover/pornstars/" },
        { name: performer.name, path },
      ]),
    ],
  });

  return (
    <>
      <script type="application/ld+json" data-performer-profile="true" dangerouslySetInnerHTML={{ __html: structuredData }} />
      <EpornerStaticPerformerSnapshot performer={performer} profile={getStaticPerformerProfile(performer.id)} />
      <EpornerPornstarProfile key={performer.id} initialPerformer={performer} permanent />
    </>
  );
}
