import type { Metadata } from "next";
import EpornerPornstars from "@/components/EpornerPornstars";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  title: { absolute: "Performer Directory and Profiles (18+) | VibePulse" },
  description: "Browse the external performer directory and open on-site profiles with related videos and age-gated listing images.",
  openGraph: { url: siteUrlForPath("/discover/pornstars/") },
  alternates: { canonical: "/discover/pornstars/", languages: languageAlternates("/discover/pornstars/") },
  robots: { index: true, follow: true },
  other: { rating: "RTA-5042-1996-1400-1577-RTA" },
};

export default function EpornerPornstarsPage() {
  return <EpornerPornstars />;
}
