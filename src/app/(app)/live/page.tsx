import type { Metadata } from "next";
import LiveView from "./view";

export const metadata: Metadata = {
  title: "Live",
  description: "Live broadcasts and audio rooms from the community.",
  alternates: { canonical: "/live" },
};

export default function LivePage() {
  return <LiveView />;
}
