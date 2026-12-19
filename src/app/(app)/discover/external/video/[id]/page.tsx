import type { Metadata } from "next";
import { notFound } from "next/navigation";
import EpornerStaticVideo from "@/components/EpornerStaticVideo";
import { getStaticCatalog, getStaticVideo } from "@/lib/eporner/server-catalog";
import { externalVideoPath } from "@/lib/eporner/static-routes";
import { brandedSeoTitle, languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

type VideoPageProps = { params: Promise<{ id: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return getStaticCatalog().videos.map((video) => ({ id: video.id }));
}

export async function generateMetadata({ params }: VideoPageProps): Promise<Metadata> {
  const { id } = await params;
  const video = getStaticVideo(id);
  if (!video) return {};
  const path = externalVideoPath(video.id);
  const title = brandedSeoTitle(`${video.title} adult video details (18+)`, "VibePulse", "External video details (18+) | VibePulse");
  const description = `${video.title}. External adult video; playback and previews require age confirmation.`;
  return {
    title: { absolute: title },
    description,
    openGraph: { url: siteUrlForPath(path), title, description },
    alternates: { canonical: path, languages: languageAlternates(path) },
    robots: { index: true, follow: true },
    other: { rating: "RTA-5042-1996-1400-1577-RTA" },
  };
}

export default async function PermanentExternalVideoPage({ params }: VideoPageProps) {
  const { id } = await params;
  const video = getStaticVideo(id);
  if (!video) notFound();
  return <EpornerStaticVideo video={video} />;
}
