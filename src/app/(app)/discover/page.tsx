import type { Metadata } from "next";
import DiscoverView from "./view";

export const metadata: Metadata = {
  title: "Discover (18+)",
  description: "External adult videos via the Eporner API v2. Adults only.",
  alternates: { canonical: "/discover" },
  // Adult external content: keep it out of search indexes and the sitemap.
  robots: { index: false, follow: false },
};

export default function DiscoverPage() {
  return <DiscoverView />;
}
