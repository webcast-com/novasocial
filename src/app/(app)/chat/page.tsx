import type { Metadata } from "next";
import ChatView from "./view";

export const metadata: Metadata = {
  title: "Groups",
  description: "Realtime group chat rooms for the community.",
  alternates: { canonical: "/chat" },
};

export default function ChatPage() {
  return <ChatView />;
}
