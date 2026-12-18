import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import ChatView from "./view";

export const metadata: Metadata = {
  title: { absolute: "Community Chat and Direct Message Groups | VibePulse" },
  description: "Realtime group chat rooms for the community.",
  openGraph: { url: siteUrlForPath("/chat/") },
  alternates: { canonical: "/chat/", languages: languageAlternates("/chat/") },
};

export default function ChatPage() {
  return <ChatView />;
}
