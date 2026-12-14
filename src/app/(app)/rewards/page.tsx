import type { Metadata } from "next";
import RewardsView from "./view";

export const metadata: Metadata = {
  title: "Rewards Store",
  description: "Spend your hard-earned points in the VibePulse rewards store.",
  alternates: { canonical: "/rewards" },
};

export default function RewardsPage() {
  return <RewardsView />;
}
