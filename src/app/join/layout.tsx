import type { Metadata } from "next";

/**
 * Invite landing page metadata.
 *
 * The static export is built ahead of time, so the referrer's name cannot be
 * looked up here. The page itself reads `?ref=` on the client and every invite
 * link still shares a rich, correctly-titled preview.
 */
export const metadata: Metadata = {
  title: "Join VibePulse — Earn Points For Every Interaction",
  description:
    "Earn loyalty points for posts, reactions, comments, shares, group chats, daily quests and referrals. Claim your +200 point sign-up bonus!",
  openGraph: {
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
