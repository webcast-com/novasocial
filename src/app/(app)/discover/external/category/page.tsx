import type { Metadata } from "next";
import Link from "next/link";
import { ExternalLink } from "lucide-react";
import { epornerCategoryPath, getEpornerCategories } from "@/lib/eporner/category-catalog";
import { getStaticCatalog } from "@/lib/eporner/server-catalog";
import { EPORNER_TERMS_URL } from "@/lib/eporner/client";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  title: { absolute: "External Video Category Pages and Listings (18+) | VibePulse" },
  description: "Browse permanent external Eporner category pages. Catalog metadata is visible; previews and playback require age confirmation.",
  openGraph: { url: siteUrlForPath("/discover/external/category/") },
  alternates: { canonical: "/discover/external/category/", languages: languageAlternates("/discover/external/category/") },
  robots: { index: true, follow: true },
  other: { rating: "RTA-5042-1996-1400-1577-RTA" },
};

export default function ExternalCategoryIndexPage() {
  const categories = getStaticCatalog().categories.length ? getStaticCatalog().categories : getEpornerCategories();
  return (
    <div className="mx-auto w-full max-w-6xl space-y-6">
      <Link href="/discover/#external-catalog" className="inline-flex items-center gap-2 rounded-lg py-2 text-sm font-bold text-slate-400 transition hover:text-white">
        ← External Discover catalog
      </Link>
      <header className="rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-indigo-950/70 via-slate-950 to-slate-950 p-5 sm:p-7">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">Third-party listings</p>
        <h1 className="mt-1 text-2xl font-black text-white sm:text-3xl">External video categories (18+)</h1>
        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-slate-300">
          Permanent category pages for the external Eporner catalog. Titles and category metadata are available for discovery; video previews and playback remain age-gated.
        </p>
        <p className="mt-3 text-xs font-bold text-slate-400">{categories.length} validated categories in the build snapshot</p>
      </header>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
        {categories.map((category) => (
          <Link
            key={category.id}
            href={epornerCategoryPath(category.slug)}
            className="rounded-2xl border border-slate-700 bg-slate-900/70 px-4 py-3 text-sm font-bold text-slate-200 transition hover:border-indigo-400/50 hover:bg-indigo-500/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-400"
          >
            {category.name}
          </Link>
        ))}
      </div>
      <p className="text-xs leading-relaxed text-slate-500">
        Category metadata is supplied by the{" "}
        <a href="https://www.eporner.com/api/v2/" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 underline underline-offset-2 hover:text-slate-400">
          Eporner API <ExternalLink className="h-3 w-3" aria-hidden="true" />
        </a>
        . Use is subject to Eporner&apos;s <a href={EPORNER_TERMS_URL} target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-slate-400">terms of use</a>.
      </p>
    </div>
  );
}
