import type { Metadata } from "next";
import ReelsView from "./view";

export const metadata: Metadata = {
  title: "Reels",
  description: "Short creator videos from the community — watch, react, save and share.",
  alternates: { canonical: "/reels" },
};

export default function ReelsPage() {
  return <ReelsView />;
}
