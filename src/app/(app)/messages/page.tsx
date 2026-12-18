import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import MessagesView from "./view";

// Private inbox: real URL for members, but never indexed.
export const metadata: Metadata = {
  title: { absolute: "Private Community Messages and Conversations | VibePulse" },
  description: "Private one-to-one conversations between community members.",
  openGraph: { url: siteUrlForPath("/messages/") },
  alternates: { languages: languageAlternates("/messages/") },
  robots: { index: false, follow: true },
};

export default function MessagesPage() {
  return <MessagesView />;
}
