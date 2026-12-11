import type { Metadata } from "next";
import QuestsView from "./view";

export const metadata: Metadata = {
  title: "Quests",
  description: "Daily quests, streaks and challenges — earn bonus points every day.",
  alternates: { canonical: "/quests" },
};

export default function QuestsPage() {
  return <QuestsView />;
}
