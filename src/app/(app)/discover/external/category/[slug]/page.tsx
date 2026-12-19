import type { Metadata } from "next";
import { notFound } from "next/navigation";
import EpornerCategoryPage from "@/components/EpornerCategoryPage";
import { epornerCategoryPath, getEpornerCategories, getEpornerCategoryBySlug } from "@/lib/eporner/category-catalog";
import { brandedSeoTitle, languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

type CategoryPageProps = { params: Promise<{ slug: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return getEpornerCategories().map((category) => ({ slug: category.slug }));
}

export async function generateMetadata({ params }: CategoryPageProps): Promise<Metadata> {
  const { slug } = await params;
  const category = getEpornerCategoryBySlug(slug);
  if (!category) return {};
  const path = epornerCategoryPath(category.slug);
  const brandSuffix = " | VibePulse";
  const shortTopic = `${category.name} external videos (18+)`;
  const mediumTopic = `${category.name} external videos and listings (18+)`;
  const longTopic = `${category.name} external video category and listings (18+)`;
  const topic = shortTopic.length + brandSuffix.length >= 50
    ? shortTopic
    : mediumTopic.length + brandSuffix.length >= 50
      ? mediumTopic
      : longTopic;
  const title = brandedSeoTitle(topic, "VibePulse", "External video category and listings (18+) | VibePulse");
  const description = `Browse external Eporner listings in ${category.name}. Catalog titles and counts are visible; previews and playback require age confirmation.`;
  return {
    title: { absolute: title },
    description,
    openGraph: { url: siteUrlForPath(path), title, description },
    alternates: { canonical: path, languages: languageAlternates(path) },
    robots: { index: true, follow: true },
    other: { rating: "RTA-5042-1996-1400-1577-RTA" },
  };
}

export default async function ExternalCategoryPage({ params }: CategoryPageProps) {
  const { slug } = await params;
  const category = getEpornerCategoryBySlug(slug);
  if (!category) notFound();
  return <EpornerCategoryPage category={category} />;
}
