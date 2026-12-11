import type { Metadata } from "next";
import MessagesView from "./view";

// Private inbox: real URL for members, but never indexed.
export const metadata: Metadata = {
  title: "Messages",
  description: "Private one-to-one conversations between community members.",
  robots: { index: false, follow: true },
};

export default function MessagesPage() {
  return <MessagesView />;
}
