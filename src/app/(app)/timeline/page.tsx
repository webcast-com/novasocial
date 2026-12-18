import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import TimelineView from "./view";

export const metadata: Metadata = {
  title: { absolute: "Community Activity Timeline and Points Log | VibePulse" },
  description: "Recent activity across the VibePulse community.",
  openGraph: { url: siteUrlForPath("/timeline/") },
  alternates: { canonical: "/timeline/", languages: languageAlternates("/timeline/") },
};

export default function TimelinePage() {
  return <TimelineView />;
}
