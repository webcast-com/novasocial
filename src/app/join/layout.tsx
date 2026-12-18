import type { Metadata } from "next";
import { languageAlternates, siteUrlForPath } from "@/lib/seo/metadata";

/**
 * Invite landing page metadata.
 *
 * The static export is built ahead of time, so the referrer's name cannot be
 * looked up here. The page itself reads `?ref=` on the client and every invite
 * link still shares a rich, correctly-titled preview.
 */
export const metadata: Metadata = {
  alternates: { languages: languageAlternates("/join/") },
  title: { absolute: "Join the Community and Earn Points and Rewards | VibePulse" },
  description:
    "Earn loyalty points for posts, reactions, comments, shares, group chats, daily quests and referrals. Claim your +200 point sign-up bonus!",
  openGraph: {
    url: siteUrlForPath("/join/"),
    title: "You have been invited to VibePulse",
    description:
      "Join the gamified community where every post, reaction, comment and referral earns loyalty points.",
    type: "website",
    siteName: "VibePulse",
    images: [
      {
        url: "https://api.dicebear.com/7.x/avataaars/svg?seed=vibepulse",
        width: 400,
        height: 400,
        alt: "Join VibePulse",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "You have been invited to VibePulse",
    description: "Join with a referral link and claim your +200 point welcome bonus.",
    images: ["https://api.dicebear.com/7.x/avataaars/svg?seed=vibepulse"],
  },
};

export default function JoinLayout({ children }: { children: React.ReactNode }) {
  return <>{children}</>;
}
