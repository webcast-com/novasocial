import type { Metadata } from "next";
import { notFound } from "next/navigation";
import EpornerStaticCategorySnapshot from "@/components/EpornerStaticCategorySnapshot";
import { getStaticCatalog, getStaticCategory } from "@/lib/eporner/server-catalog";
import { externalCategoryPath } from "@/lib/eporner/static-routes";
import { breadcrumbListJsonLd, serializeJsonLd } from "@/lib/seo/jsonld";
import { brandedSeoTitle, languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

type ContinuationProps = { params: Promise<{ slug: string; page: string }> };

export const dynamicParams = false;

export function generateStaticParams() {
  return getStaticCatalog().categories.flatMap((category) =>
    category.pages.filter((page) => page.page > 1 && page.videos.length > 0).map((page) => ({ slug: category.slug, page: String(page.page) })),
  );
}

function pageFor(slug: string, page: string) {
  const category = getStaticCategory(slug);
  const pageNumber = Number(page);
  if (!category || !Number.isInteger(pageNumber) || pageNumber < 2) return null;
  const row = category.pages.find((item) => item.page === pageNumber && item.videos.length > 0);
  return row ? { category, page: row } : null;
}

export async function generateMetadata({ params }: ContinuationProps): Promise<Metadata> {
  const { slug, page } = await params;
  const found = pageFor(slug, page);
  if (!found) return {};
  const path = externalCategoryPath(found.category.slug, found.page.page);
  const title = brandedSeoTitle(`${found.category.name} external videos page ${found.page.page} (18+)`, "VibePulse", "External video category continuation (18+) | VibePulse");
  const description = `Page ${found.page.page} of validated external ${found.category.name} listings. Previews and playback require age confirmation.`;
  return {
    title: { absolute: title },
    description,
    openGraph: { url: siteUrlForPath(path), title, description },
    alternates: { canonical: path, languages: languageAlternates(path) },
    robots: { index: true, follow: true },
    other: { rating: "RTA-5042-1996-1400-1577-RTA" },
  };
}

export default async function ExternalCategoryContinuationPage({ params }: ContinuationProps) {
  const { slug, page } = await params;
  const found = pageFor(slug, page);
  if (!found) notFound();
  const { category, page: row } = found;
  const path = externalCategoryPath(category.slug, row.page);
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(breadcrumbListJsonLd([
        { name: "Home", path: "/" },
        { name: "External categories", path: "/discover/external/category/" },
        { name: category.name, path: externalCategoryPath(category.slug) },
        { name: `Page ${row.page}`, path },
      ])) }} />
      <header><p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">External catalog · 18+</p><h1 className="mt-1 text-2xl font-black text-white sm:text-3xl">{category.name} external videos — page {row.page}</h1></header>
      <EpornerStaticCategorySnapshot category={category} page={row.page} videos={row.videos} pageCount={category.pages.length} totalCount={category.totalCount} showLiveLink />
    </>
  );
}
