import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import LiveView from "./view";

export const metadata: Metadata = {
  title: { absolute: "Live Community Video and Audio Broadcasts | VibePulse" },
  description: "Live broadcasts and audio rooms from the community.",
  openGraph: { url: siteUrlForPath("/live/") },
  alternates: { canonical: "/live/", languages: languageAlternates("/live/") },
};

export default function LivePage() {
  return <LiveView />;
}
