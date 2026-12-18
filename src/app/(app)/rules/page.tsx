import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import RulesView from "./view";

// Admin tool: real URL for operators, never indexed.
export const metadata: Metadata = {
  title: { absolute: "Admin Activity Point Rules and Controls | VibePulse" },
  description: "Admin rule engine for points, rewards and platform events.",
  openGraph: { url: siteUrlForPath("/rules/") },
  alternates: { languages: languageAlternates("/rules/") },
  robots: { index: false, follow: true },
};

export default function RulesPage() {
  return <RulesView />;
}
