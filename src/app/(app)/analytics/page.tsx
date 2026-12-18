import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import AnalyticsView from "./view";

export const metadata: Metadata = {
  title: { absolute: "Community Activity Analytics and Engagement | VibePulse" },
  description: "Platform-wide engagement stats for the VibePulse community.",
  openGraph: { url: siteUrlForPath("/analytics/") },
  alternates: { canonical: "/analytics/", languages: languageAlternates("/analytics/") },
};

export default function AnalyticsPage() {
  return <AnalyticsView />;
}
