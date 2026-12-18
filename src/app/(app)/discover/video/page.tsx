import type { Metadata } from "next";
import EpornerVideoDetail from "@/components/EpornerVideoDetail";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  title: { absolute: "Adult Video Details and Related Performers | VibePulse" },
  description: "Video details and related category results for this external adult video. Adults only.",
  robots: { index: true, follow: true },
  openGraph: { url: siteUrlForPath("/discover/video/") },
  alternates: { canonical: "/discover/video/", languages: languageAlternates("/discover/video/") },
  other: { rating: "RTA-5042-1996-1400-1577-RTA" },
};

export default function DiscoverVideoPage() {
  return <EpornerVideoDetail />;
}
