import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import ReferralsView from "./view";

export const metadata: Metadata = {
  title: { absolute: "Community Referral Program and Loyalty Rewards | VibePulse" },
  description: "Invite friends to VibePulse and earn 200 points for every referral.",
  openGraph: { url: siteUrlForPath("/referrals/") },
  alternates: { canonical: "/referrals/", languages: languageAlternates("/referrals/") },
};

export default function ReferralsPage() {
  return <ReferralsView />;
}
