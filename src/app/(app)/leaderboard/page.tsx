import type { Metadata } from "next";
import LeaderboardView from "./view";

export const metadata: Metadata = {
  title: "Leaderboard",
  description: "See who is topping the VibePulse community rankings.",
  alternates: { canonical: "/leaderboard" },
};

export default function LeaderboardPage() {
  return <LeaderboardView />;
}
