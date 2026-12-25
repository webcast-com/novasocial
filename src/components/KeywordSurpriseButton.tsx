"use client";

import { useRouter } from "next/navigation";
import { Shuffle } from "lucide-react";
import { keywordPath } from "@/lib/eporner/static-routes";

/** Jump to a random keyword page so internal link weight spreads across the
 *  whole keyword set instead of only the first cards in the grid. */
export default function KeywordSurpriseButton({ slugs }: { slugs: string[] }) {
  const router = useRouter();
  if (!slugs.length) return null;
  const pickRandomKeyword = () => {
    const slug = slugs[Math.floor(Math.random() * slugs.length)];
    const path = keywordPath(slug);
    if (path) router.push(path);
  };
  return (
    <button
      type="button"
      onClick={pickRandomKeyword}
      className="inline-flex w-fit items-center gap-2 rounded-xl border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-bold text-indigo-200 transition hover:border-indigo-400/50"
    >
      <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
      Surprise me
    </button>
  );
}
