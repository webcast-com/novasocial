import type { Metadata } from "next";
import DiscoverView from "./view";

export const metadata: Metadata = {
  title: "Discover (18+)",
  description: "External adult videos via the Eporner API v2. Adults only.",
  alternates: { canonical: "/discover" },
  robots: { index: true, follow: true },
  other: { rating: "RTA-5042-1996-1400-1577-RTA" },
};

export default function DiscoverPage() {
  return <DiscoverView />;
}
