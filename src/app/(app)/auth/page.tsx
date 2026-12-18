import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";
import AuthView from "./view";

// Sign-in form: reachable by URL, but not useful to search engines.
export const metadata: Metadata = {
  title: { absolute: "Community Account Sign In and Registration | VibePulse" },
  description: "Sign in to VibePulse to earn points, streaks and rewards.",
  openGraph: { url: siteUrlForPath("/auth/") },
  alternates: { languages: languageAlternates("/auth/") },
  robots: { index: false, follow: true },
};

export default function AuthPage() {
  return <AuthView />;
}
