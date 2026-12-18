import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import RewardsView from "./view";

export const metadata: Metadata = {
  title: { absolute: "Community Rewards Store and Point Redemptions | VibePulse" },
  description: "Spend your hard-earned points in the VibePulse rewards store.",
  openGraph: { url: siteUrlForPath("/rewards/") },
  alternates: { canonical: "/rewards/", languages: languageAlternates("/rewards/") },
};

export default function RewardsPage() {
  return <RewardsView />;
}
