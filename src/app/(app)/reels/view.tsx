"use client";

import ReelsFeed from "@/components/ReelsFeed";
import type { ShortReel } from "@/lib/eporner/short-reels";
import { useApp } from "@/lib/app-state";

export default function ReelsView({ shortVideos }: { shortVideos: ShortReel[] }) {
  const { addToast } = useApp();

  return <ReelsFeed shortVideos={shortVideos} onShowToast={addToast} />;
}
