import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import HomeView from "./home-view";

const title = "Community Activity Feed and Rewards Platform | VibePulse";
const description = "Earn loyalty points, join the community feed, and browse validated external video discovery. Adults only for external previews and playback.";

export const metadata: Metadata = {
  title: { absolute: title },
  description,
  openGraph: { url: siteUrlForPath("/"), title, description },
  alternates: { canonical: "/", languages: languageAlternates("/") },
  robots: { index: true, follow: true },
};

/** The server layout supplies the static external snapshot beside this feed. */
export default function Home() {
  return <HomeView />;
}
