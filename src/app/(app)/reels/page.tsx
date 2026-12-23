import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import { getShortCatalogVideos } from "@/lib/eporner/server-catalog";
import { getEpornerCategories } from "@/lib/eporner/category-catalog";
import { collectReelKeywords, describesAbuse, type ReelKeyword } from "@/lib/eporner/reel-keywords";
import {
  SHORT_REEL_FEED_LIMIT,
  SHORT_REEL_MAX_SECONDS,
  toShortReel,
  type ReelCategoryOption,
  type ShortReel,
} from "@/lib/eporner/short-reels";
import ReelsView from "./view";

const title = "Short Videos and Creator Reels under 5 Minutes | VibePulse";
const description =
  "Short videos from the validated external catalog — every clip is five minutes or less. Filter by category or keyword, save, share, and open full listings. Previews and playback require age confirmation.";

/** Shorts cutoff for the reels player: every build-time catalog clip ≤5 minutes
 *  (up to the feed ceiling). The client then pages the provider API for more. */
const shortCatalog = getShortCatalogVideos(SHORT_REEL_MAX_SECONDS, SHORT_REEL_FEED_LIMIT).filter(
  (video) => !describesAbuse(video),
);
const shortVideos: ShortReel[] = shortCatalog.map(toShortReel);

/** The provider's full category list, so the rail can offer every tag — not just
 *  the ones that happen to have clips in this build's snapshot. */
const providerCategories = getEpornerCategories();
const catalogCategories: ReelCategoryOption[] = providerCategories.map(({ name, slug }) => ({ name, slug }));

/** Ranked keywords/tags carried by the snapshot clips, for the keyword cloud. */
const keywords: ReelKeyword[] = collectReelKeywords(shortCatalog, providerCategories, 72);

/** A long, page-specific keyword list: branded terms, every validated category,
 *  the topics the clips themselves carry, and the long-tail phrases the page
 *  exists to answer. */
const seoKeywords = Array.from(
  new Set([
    "short videos",
    "creator reels",
    "short clips",
    "clips under five minutes",
    "five minute videos",
    "short adult videos",
    "18+ short videos",
    "vertical video feed",
    "reels feed",
    "VibeReels",
    "VibePulse",
    ...providerCategories.flatMap((category) => [`${category.name} videos`, `${category.name} clips`, category.name]),
    ...keywords.flatMap((keyword) => [keyword.label, `${keyword.label} videos`]),
    "browse short videos by category",
    "browse short videos by keyword",
  ]),
).slice(0, 180);

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  keywords: seoKeywords,
  openGraph: { url: siteUrlForPath("/reels/"), title, description },
  alternates: { canonical: "/reels/", languages: languageAlternates("/reels/") },
  robots: { index: true, follow: true },
  other: { rating: "RTA-5042-1996-1400-1577-RTA" },
};

export default function ReelsPage() {
  return <ReelsView shortVideos={shortVideos} catalogCategories={catalogCategories} keywords={keywords} />;
}
