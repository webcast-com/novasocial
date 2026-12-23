import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, Clapperboard, ExternalLink, Search } from "lucide-react";
import EpornerStaticVideoGrid from "@/components/EpornerStaticVideoGrid";
import { AgeConfirmationPrompt } from "@/components/discover/AgeGatedMedia";
import { reelsKeywordHref } from "@/lib/eporner/featured-keywords";
import { getStaticCatalog, getStaticKeywordPage, type StaticCategory, type StaticKeywordPage } from "@/lib/eporner/server-catalog";
import { externalCategoryPath, externalVideoPath, keywordPath } from "@/lib/eporner/static-routes";
import { breadcrumbListJsonLd, serializeJsonLd } from "@/lib/seo/jsonld";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

/**
 * One page per word of `pages` in data/featured-keywords.json, made for search engines and
 * the people who arrive from them. The daily build picks the videos, and they are part of
 * the HTML. A word with too few videos has no page (`scripts/generate-eporner-seo.mjs`).
 */
type KeywordPageProps = { params: Promise<{ slug: string }> };

const RELATED_CATEGORIES = 8;
/** Categories about picture quality, which say nothing about the videos themselves. */
const QUALITY_CATEGORY = /^(?:hd|hq|4k|60fps|uncategorized)/;

const CHIP = "inline-flex min-h-10 items-center rounded-full border border-slate-700 bg-slate-900 px-4 text-sm font-bold text-slate-200 transition hover:border-indigo-400/50 hover:text-white";

export const dynamicParams = false;

export function generateStaticParams() {
  return getStaticCatalog().keywordPages.map((page) => ({ slug: page.slug }));
}

/** Search results show about 60 characters: a long word leaves no room for "Updated Daily". */
function searchTitle(name: string): string {
  const title = `${name} Porn Videos, Updated Daily (18+) | VibePulse`;
  if (title.length > 60) return `${name} Porn Videos (18+) | VibePulse`;
  return title.length < 50 ? `Watch ${title}` : title;
}

/** The categories most of the page's videos belong to. */
function relatedCategories(page: StaticKeywordPage): StaticCategory[] {
  const uses = (category: StaticCategory) =>
    page.videos.filter((video) => video.categories?.some((item) => item.slug === category.slug)).length;
  return getStaticCatalog().categories
    .filter((category) => !QUALITY_CATEGORY.test(category.slug) && uses(category) > 1)
    .sort((a, b) => uses(b) - uses(a))
    .slice(0, RELATED_CATEGORIES);
}

export async function generateMetadata({ params }: KeywordPageProps): Promise<Metadata> {
  const { slug } = await params;
  const page = getStaticKeywordPage(slug);
  if (!page) return {};
  const path = keywordPath(page.slug);
  const title = searchTitle(page.name);
  const description = `${page.name} porn videos: the most watched of the past month, picked from ${page.totalCount.toLocaleString("en")} and updated every day. Adults only; previews and playback need an age confirmation.`;
  return {
    title: { absolute: title },
    description,
    openGraph: { url: siteUrlForPath(path), title, description },
    alternates: { canonical: path, languages: languageAlternates(path) },
    robots: { index: true, follow: true },
    other: { rating: "RTA-5042-1996-1400-1577-RTA" },
  };
}

export default async function ExternalKeywordPage({ params }: KeywordPageProps) {
  const { slug } = await params;
  const page = getStaticKeywordPage(slug);
  if (!page) notFound();
  const { generatedAt, keywordPages } = getStaticCatalog();
  const path = keywordPath(page.slug);
  const heading = `${page.name} porn videos`;
  const updated = generatedAt
    ? new Date(generatedAt).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })
    : "";
  const categories = relatedCategories(page);
  const otherPages = keywordPages.filter((other) => other.slug !== page.slug);
  const structuredData = {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "CollectionPage",
        name: heading,
        url: siteUrlForPath(path),
        isFamilyFriendly: false,
        ...(generatedAt ? { dateModified: generatedAt } : {}),
        mainEntity: {
          "@type": "ItemList",
          numberOfItems: page.videos.length,
          itemListElement: page.videos.map((video, index) => ({
            "@type": "ListItem",
            position: index + 1,
            url: siteUrlForPath(externalVideoPath(video.id)),
            name: video.title,
          })),
        },
      },
      breadcrumbListJsonLd([
        { name: "Home", path: "/" },
        { name: "Discover", path: "/discover/" },
        { name: heading, path },
      ]),
    ],
  };
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6" data-keyword-page={page.slug}>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(structuredData) }} />
      <Link href="/discover/" className="inline-flex min-h-10 items-center gap-2 text-sm font-bold text-slate-400 transition hover:text-white">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Discover
      </Link>
      <header className="rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-indigo-950/70 via-slate-950 to-slate-950 p-5 sm:p-7">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Videos on Eporner · 18+</p>
        <h1 className="mt-1 text-2xl font-black text-white sm:text-3xl">{heading}</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">
          {page.videos.length} videos, picked from the most watched of the past month out of {page.totalCount.toLocaleString("en")} on Eporner.
          {" "}The list is updated every day{updated ? <>, last on <time dateTime={generatedAt!.slice(0, 10)}>{updated}</time></> : null}.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <Link href={reelsKeywordHref(page.name)} className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-indigo-600 px-3.5 text-sm font-bold text-white transition hover:bg-indigo-500">
            <Clapperboard className="h-4 w-4" aria-hidden="true" /> Short clips
          </Link>
          <Link href={`/discover/?q=${encodeURIComponent(page.name)}`} aria-label={`See all ${page.name} videos on Discover`} className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3.5 text-sm font-bold text-slate-200 transition hover:border-indigo-400/50 hover:text-white">
            <Search className="h-4 w-4" aria-hidden="true" /> See all
          </Link>
        </div>
      </header>
      <AgeConfirmationPrompt />
      <EpornerStaticVideoGrid videos={page.videos} eyebrow="" heading="Most watched this month" />
      {categories.length > 0 && (
        <nav aria-labelledby="related-categories" className="space-y-3">
          <h2 id="related-categories" className="text-lg font-black text-white">Categories of these videos</h2>
          <div className="flex flex-wrap gap-2">
            {categories.map((category) => <Link key={category.slug} href={externalCategoryPath(category.slug)} className={CHIP}>{category.name}</Link>)}
          </div>
        </nav>
      )}
      {otherPages.length > 0 && (
        <nav aria-labelledby="other-topics" className="space-y-3">
          <h2 id="other-topics" className="text-lg font-black text-white">More topics</h2>
          <div className="flex flex-wrap gap-2">
            {otherPages.map((other) => <Link key={other.slug} href={keywordPath(other.slug)} className={CHIP}>{other.name}</Link>)}
          </div>
        </nav>
      )}
      <p className="text-xs leading-relaxed text-slate-500">
        Titles and numbers come from{" "}
        <a href="https://www.eporner.com/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-slate-300">
          Eporner <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
        , which hosts the videos.
      </p>
    </div>
  );
}
