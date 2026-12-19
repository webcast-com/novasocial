import Link from "next/link";
import CuratedDiscoverIndex from "@/components/discover/CuratedDiscoverIndex";
import EpornerBrowser from "@/components/EpornerBrowser";

export default function DiscoverView() {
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
        <EpornerBrowser />
      </section>
    </div>
  );
}
