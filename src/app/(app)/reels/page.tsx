import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import ReelsView from "./view";

export const metadata: Metadata = {
  title: { absolute: "Creator Reels and Short Community Videos | VibePulse" },
  description: "Short creator videos from the community — watch, react, save and share.",
  openGraph: { url: siteUrlForPath("/reels/") },
  alternates: { canonical: "/reels/", languages: languageAlternates("/reels/") },
};

export default function ReelsPage() {
  return <ReelsView />;
}
