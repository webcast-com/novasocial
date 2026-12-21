import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import { getShortCatalogVideos } from "@/lib/eporner/server-catalog";
import { SHORT_REEL_MAX_SECONDS, toShortReel, type ShortReel } from "@/lib/eporner/short-reels";
import ReelsView from "./view";

const title = "Short Videos and Creator Reels under 5 Minutes | VibePulse";
const description =
  "Short videos from the validated external catalog — clips of five minutes or less. Save, share, and open full listings. Previews and playback require age confirmation.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  openGraph: { url: siteUrlForPath("/reels/"), title, description },
  alternates: { canonical: "/reels/", languages: languageAlternates("/reels/") },
  robots: { index: true, follow: true },
  other: { rating: "RTA-5042-1996-1400-1577-RTA" },
};

/** Shorts cutoff for the reels player: build-time catalog clips ≤5 minutes.
 *  When the snapshot is empty the client falls back to a live API search. */
const shortVideos: ShortReel[] = getShortCatalogVideos(SHORT_REEL_MAX_SECONDS, 30).map(toShortReel);

export default function ReelsPage() {
  return <ReelsView shortVideos={shortVideos} />;
}
