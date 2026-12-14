import type { Metadata } from "next";
import RulesView from "./view";

// Admin tool: real URL for operators, never indexed.
export const metadata: Metadata = {
  title: "Rule Engine",
  description: "Admin rule engine for points, rewards and platform events.",
  robots: { index: false, follow: true },
};

export default function RulesPage() {
  return <RulesView />;
}
