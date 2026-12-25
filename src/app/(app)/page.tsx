import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import { FEED_CATEGORIES } from "@/lib/feed-categories";
import { getStaticCatalog } from "@/lib/eporner/server-catalog";
import HomeView from "./home-view";

const title = "Community Activity Feed and Rewards Platform | VibePulse";
const description = "Earn loyalty points, join the community feed, and browse validated external video discovery. Adults only for external previews and playback.";

/** Mirror the two category sets rendered on this page: the community feed
 *  filter chips (CommunityStream) and the external snapshot nav
 *  (EpornerHomeSnapshot shows the first 24 catalog categories). */
const snapshotCategoryNames = getStaticCatalog().categories
  .slice(0, 24)
  .map((category) => category.name);
const keywords = ["XXX videos", ...FEED_CATEGORIES, ...snapshotCategoryNames].filter(
  (keyword, index, all) => all.indexOf(keyword) === index,
);

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  keywords,
  openGraph: { url: siteUrlForPath("/"), title, description },
  alternates: { canonical: "/", languages: languageAlternates("/") },
  robots: { index: true, follow: true },
};

/** The server layout supplies the static external snapshot beside this feed. */
export default function Home() {
  return <HomeView />;
}
