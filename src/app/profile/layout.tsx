import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

export const metadata: Metadata = {
  title: { absolute: "Community Member Profile and Account Settings | VibePulse" },
  description: "View a VibePulse member profile, community activity, and account settings.",
  openGraph: { url: siteUrlForPath("/profile/") },
  alternates: { languages: languageAlternates("/profile/") },
};

export default function ProfileLayout({ children }: { children: React.ReactNode }) {
  return children;
}
