import type { Metadata } from "next";
import TimelineView from "./view";

export const metadata: Metadata = {
  title: "Activity",
  description: "Recent activity across the VibePulse community.",
  alternates: { canonical: "/timeline" },
};

export default function TimelinePage() {
  return <TimelineView />;
}
