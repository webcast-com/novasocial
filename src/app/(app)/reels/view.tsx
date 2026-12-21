"use client";

import ReelsFeed from "@/components/ReelsFeed";
import type { ReelKeyword } from "@/lib/eporner/reel-keywords";
import type { ReelCategoryOption, ShortReel } from "@/lib/eporner/short-reels";
import { useApp } from "@/lib/app-state";

export default function ReelsView({
  shortVideos,
  catalogCategories,
  keywords,
}: {
  shortVideos: ShortReel[];
  catalogCategories: ReelCategoryOption[];
  keywords: ReelKeyword[];
}) {
  const { addToast } = useApp();

  return (
    <ReelsFeed
      shortVideos={shortVideos}
      catalogCategories={catalogCategories}
      keywords={keywords}
      onShowToast={addToast}
    />
  );
}
