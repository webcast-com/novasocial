import Link from "next/link";
import CuratedDiscoverIndex from "@/components/discover/CuratedDiscoverIndex";
import EpornerBrowser from "@/components/EpornerBrowser";
import { getStaticCatalog } from "@/lib/eporner/server-catalog";
import { keywordPath } from "@/lib/eporner/static-routes";

export default function DiscoverView() {
  const { keywordPages } = getStaticCatalog();
  return (
    <div className="space-y-8">
      <CuratedDiscoverIndex />
      <section id="external-catalog" aria-labelledby="external-catalog-heading" className="space-y-4 border-t border-slate-800 pt-8">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-500">Third-party listings</p>
            <h2 id="external-catalog-heading" className="mt-1 text-xl font-black text-white sm:text-2xl">External Eporner catalog</h2>
          </div>
          <Link href="/discover/external/category/" className="rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-slate-300 transition hover:border-indigo-400/50 hover:text-white">
            Browse category pages
          </Link>
        </div>
        {keywordPages.length > 0 && (
          <nav aria-label="Popular topics" className="flex flex-wrap items-center gap-2">
            <span className="mr-1 text-sm font-bold text-slate-400">Popular topics</span>
            {keywordPages.map((page) => (
              <Link key={page.slug} href={keywordPath(page.slug)} className="inline-flex min-h-10 items-center rounded-full border border-slate-700 bg-slate-900 px-4 text-sm font-bold text-slate-200 transition hover:border-indigo-400/50 hover:text-white">
                {page.name}
              </Link>
            ))}
          </nav>
        )}
        <EpornerBrowser />
      </section>
    </div>
  );
}
