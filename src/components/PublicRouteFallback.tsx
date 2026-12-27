import Link from "next/link";

export interface PublicRouteContent {
  eyebrow: string;
  title: string;
  description: string;
  highlights: string[];
  href: string;
  linkLabel: string;
}

/**
 * Static, crawlable content for routes whose live data comes from Supabase or
 * a provider API. AppShell shows this while the browser bootstrap is running;
 * the real route component replaces it as soon as that bootstrap finishes.
 *
 * Keys are normalized route paths (without a trailing slash).
 */
export const PUBLIC_ROUTE_CONTENT: Record<string, PublicRouteContent> = {
  "/analytics": {
    eyebrow: "Community insights",
    title: "Platform activity analytics",
    description:
      "Understand how posts, reactions, comments, quests, and referrals contribute to engagement across the VibePulse community.",
    highlights: [
      "Platform-wide engagement trends",
      "Member activity and loyalty insights",
      "Live updates when the data connection is ready",
    ],
    href: "/",
    linkLabel: "Back to the community feed",
  },
  "/chat": {
    eyebrow: "Community groups",
    title: "Community chat and direct messages",
    description:
      "Join interest-based groups, collaborate with other members, and use direct conversations when you are signed in.",
    highlights: [
      "Interest-based community rooms",
      "Direct messaging for community members",
      "Realtime messages and presence",
    ],
    href: "/",
    linkLabel: "Explore the community",
  },
  "/ideas": {
    eyebrow: "Public roadmap",
    title: "Community ideas and product roadmap",
    description:
      "Share feature ideas, vote on priorities, and see what the VibePulse team plans to build next.",
    highlights: [
      "Submit a well-framed product idea",
      "Vote on community priorities",
      "Follow roadmap status updates",
    ],
    href: "/join/",
    linkLabel: "Join the community",
  },
  "/leaderboard": {
    eyebrow: "Community rankings",
    title: "Leaderboard and tier progression",
    description:
      "See how members earn points through meaningful contributions and climb the VibePulse community tiers.",
    highlights: [
      "Points for posts, reactions, and comments",
      "Referral and quest bonuses",
      "Five community loyalty tiers",
    ],
    href: "/join/",
    linkLabel: "Start earning points",
  },
  "/live": {
    eyebrow: "Live community",
    title: "Live video and audio broadcasts",
    description:
      "Discover live community broadcasts and audio rooms. Sign in to watch, host, or participate in a room.",
    highlights: [
      "Browser-to-browser live rooms",
      "Video and audio broadcasting",
      "Realtime room and viewer updates",
    ],
    href: "/auth/",
    linkLabel: "Sign in to participate",
  },
  "/quests": {
    eyebrow: "Daily engagement",
    title: "Daily quests and activity streaks",
    description:
      "Complete everyday community actions, build streaks, and earn bonus loyalty points for consistent participation.",
    highlights: [
      "Daily community challenges",
      "Consecutive-day streak multipliers",
      "Bonus points for meaningful activity",
    ],
    href: "/",
    linkLabel: "Explore the community feed",
  },
  "/reels": {
    eyebrow: "Creator reels · 18+",
    title: "Short videos and creator reels",
    description:
      "Browse short-form catalog clips, filter by topic, and open the full listing. Previews and playback require age confirmation.",
    highlights: [
      "Build-time snapshot clips",
      "Topic and category filters",
      "Age-gated previews and playback",
    ],
    href: "/discover/",
    linkLabel: "Browse Discover",
  },
  "/referrals": {
    eyebrow: "Loyalty program",
    title: "Referrals and community rewards",
    description:
      "Invite friends to VibePulse and earn loyalty points when they join the community through your invitation.",
    highlights: [
      "Referral rewards for verified sign-ups",
      "Community loyalty points",
      "Invite links available to members",
    ],
    href: "/join/",
    linkLabel: "Open the join page",
  },
  "/rewards": {
    eyebrow: "Community store",
    title: "Rewards store and point redemptions",
    description:
      "Explore ways to use your loyalty points and redeem community rewards for your participation.",
    highlights: [
      "Browse available community rewards",
      "Redeem points for perks",
      "Track reward redemptions",
    ],
    href: "/",
    linkLabel: "Earn points in the feed",
  },
  "/timeline": {
    eyebrow: "Activity log",
    title: "Community activity timeline",
    description:
      "Follow points earned and redeemed across posts, reactions, quests, referrals, and rewards across the community.",
    highlights: [
      "Recent community activity",
      "Points earned and redeemed",
      "Member activity and reward history",
    ],
    href: "/",
    linkLabel: "Back to the activity feed",
  },
  "/discover/pornstars/profile": {
    eyebrow: "Performer profiles · 18+",
    title: "Performer profiles and related videos",
    description:
      "Open a performer profile to explore reported catalog details, related listings, and age-gated preview galleries.",
    highlights: [
      "Performer catalog details",
      "Related video listings",
      "Age-gated listing-image galleries",
    ],
    href: "/discover/pornstars/",
    linkLabel: "Browse the performer directory",
  },
  "/discover/video": {
    eyebrow: "External video details · 18+",
    title: "External video details and related listings",
    description:
      "Open video metadata, related categories, and performer links. Previews and playback remain age-gated.",
    highlights: [
      "External catalog metadata",
      "Related category listings",
      "Age-gated previews and playback",
    ],
    href: "/discover/",
    linkLabel: "Back to Discover",
  },
};

export default function PublicRouteFallback({ content }: { content: PublicRouteContent }) {
  return (
    <section className="mx-auto w-full max-w-4xl space-y-6" aria-labelledby="public-route-title">
      <header className="rounded-3xl border border-indigo-400/20 bg-gradient-to-br from-indigo-950/70 via-slate-950 to-slate-950 p-5 sm:p-7">
        <p className="text-xs font-black uppercase tracking-[0.16em] text-indigo-300">{content.eyebrow}</p>
        <h1 id="public-route-title" className="mt-1 text-2xl font-black text-white sm:text-3xl">
          {content.title}
        </h1>
        <p className="mt-3 max-w-3xl text-sm leading-relaxed text-slate-300">{content.description}</p>
      </header>

      <ul className="grid gap-3 sm:grid-cols-3">
        {content.highlights.map((highlight) => (
          <li key={highlight} className="rounded-2xl border border-slate-800 bg-slate-900/60 p-4 text-sm font-semibold text-slate-200">
            <span className="mr-2 text-indigo-300" aria-hidden="true">✓</span>
            {highlight}
          </li>
        ))}
      </ul>

      <div className="flex flex-wrap items-center gap-4">
        <Link
          href={content.href}
          className="inline-flex min-h-11 items-center rounded-xl border border-indigo-400/30 bg-indigo-500/10 px-4 py-2.5 text-sm font-bold text-indigo-100 transition hover:bg-indigo-500/20"
        >
          {content.linkLabel}
        </Link>
        <span className="text-xs text-slate-500" role="status">
          Live data will refresh here when the connection is ready.
        </span>
      </div>
    </section>
  );
}
