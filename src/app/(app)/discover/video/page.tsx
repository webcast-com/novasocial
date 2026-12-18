import type { Metadata } from "next";
import EpornerVideoDetail from "@/components/EpornerVideoDetail";

export const metadata: Metadata = {
  title: "External video (18+)",
  description: "Video details and related category results for this external adult video. Adults only.",
  robots: { index: true, follow: true },
  alternates: { canonical: "/discover/video" },
  other: { rating: "RTA-5042-1996-1400-1577-RTA" },
};

export default function DiscoverVideoPage() {
  return <EpornerVideoDetail />;
}
