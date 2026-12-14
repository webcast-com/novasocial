import type { Metadata } from "next";
import ReferralsView from "./view";

export const metadata: Metadata = {
  title: "Referrals",
  description: "Invite friends to VibePulse and earn 200 points for every referral.",
  alternates: { canonical: "/referrals" },
};

export default function ReferralsPage() {
  return <ReferralsView />;
}
