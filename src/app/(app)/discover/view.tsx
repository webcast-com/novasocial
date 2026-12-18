import CuratedDiscoverIndex from "@/components/discover/CuratedDiscoverIndex";
import EpornerBrowser from "@/components/EpornerBrowser";

export default function DiscoverView() {
  return (
    <div className="space-y-8">
      <CuratedDiscoverIndex />
      <section id="external-catalog" aria-labelledby="external-catalog-heading" className="space-y-4 border-t border-slate-800 pt-8">
        <div>
          <p className="text-xs font-black uppercase tracking-[0.16em] text-slate-500">Third-party listings</p>
          <h2 id="external-catalog-heading" className="mt-1 text-xl font-black text-white sm:text-2xl">External Eporner catalog</h2>
        </div>
        <EpornerBrowser />
      </section>
    </div>
  );
}
