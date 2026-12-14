import type { Metadata } from "next";
import AnalyticsView from "./view";

export const metadata: Metadata = {
  title: "Insights",
  description: "Platform-wide engagement stats for the VibePulse community.",
  alternates: { canonical: "/analytics" },
};

export default function AnalyticsPage() {
  return <AnalyticsView />;
}
