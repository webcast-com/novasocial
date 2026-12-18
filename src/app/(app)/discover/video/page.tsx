import type { Metadata } from "next";
import EpornerVideoDetail from "@/components/EpornerVideoDetail";

export const metadata: Metadata = {
  title: "Video details (18+)",
  description: "External video details. Adults only.",
  robots: { index: false, follow: false },
};

export default function DiscoverVideoPage() {
  return <EpornerVideoDetail />;
}
