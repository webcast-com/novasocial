import type { Metadata } from "next";
import DiscoverView from "./view";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  title: { absolute: "Adult Video Discovery and Categories (18+) | VibePulse" },
  description: "Browse site-curated video pages and categories. Preview and playback access is age-gated.",
  openGraph: { url: siteUrlForPath("/discover/") },
  alternates: { canonical: "/discover/", languages: languageAlternates("/discover/") },
  robots: { index: true, follow: true },
  other: { rating: "RTA-5042-1996-1400-1577-RTA" },
};

export default function DiscoverPage() {
  return <DiscoverView />;
}
