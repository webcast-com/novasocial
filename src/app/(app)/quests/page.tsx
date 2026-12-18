import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import QuestsView from "./view";

export const metadata: Metadata = {
  title: { absolute: "Daily Community Quests and Activity Streaks | VibePulse" },
  description: "Daily quests, streaks and challenges — earn bonus points every day.",
  openGraph: { url: siteUrlForPath("/quests/") },
  alternates: { canonical: "/quests/", languages: languageAlternates("/quests/") },
};

export default function QuestsPage() {
  return <QuestsView />;
}
