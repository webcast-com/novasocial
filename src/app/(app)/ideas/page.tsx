import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import IdeasView from "./view";

export const metadata: Metadata = {
  title: { absolute: "Community Ideas and Product Roadmap Voting | VibePulse" },
  description: "Community ideas and roadmap — propose features and vote on what ships next.",
  openGraph: { url: siteUrlForPath("/ideas/") },
  alternates: { canonical: "/ideas/", languages: languageAlternates("/ideas/") },
};

export default function IdeasPage() {
  return <IdeasView />;
}
