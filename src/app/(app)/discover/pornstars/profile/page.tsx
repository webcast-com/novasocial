import type { Metadata } from "next";
import EpornerPornstarProfile from "@/components/EpornerPornstarProfile";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  title: { absolute: "Performer Profile Pages and Videos (18+) | VibePulse" },
  description: "Performer details, related videos, and age-gated listing-image galleries supplied by VibePulse.",
  openGraph: { url: siteUrlForPath("/discover/pornstars/profile/") },
  alternates: { canonical: "/discover/pornstars/profile/", languages: languageAlternates("/discover/pornstars/profile/") },
  robots: { index: true, follow: true },
  other: { rating: "RTA-5042-1996-1400-1577-RTA" },
};

export default function EpornerPornstarProfilePage() {
  return <EpornerPornstarProfile />;
}
