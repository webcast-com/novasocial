import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import LeaderboardView from "./view";

export const metadata: Metadata = {
  title: { absolute: "Community Leaderboard and Rewards Rankings | VibePulse" },
  description: "See who is topping the VibePulse community rankings.",
  openGraph: { url: siteUrlForPath("/leaderboard/") },
  alternates: { canonical: "/leaderboard/", languages: languageAlternates("/leaderboard/") },
};

export default function LeaderboardPage() {
  return <LeaderboardView />;
}
