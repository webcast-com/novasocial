import type { TierInfo } from "@/types";

/**
 * Loyalty tiers. `public.app_tier()` in Postgres applies the same thresholds, so
 * the number on a profile and the tier returned by an RPC always agree.
 */
export const TIERS: TierInfo[] = [
  { tierNumber: 1, levelName: "Novice", minPoints: 0, maxPoints: 249, badgeColor: "bg-slate-200 text-slate-800 border-slate-400", icon: "🌱" },
  { tierNumber: 2, levelName: "Contributor", minPoints: 250, maxPoints: 699, badgeColor: "bg-blue-100 text-blue-800 border-blue-400", icon: "🚀" },
  { tierNumber: 3, levelName: "Rising Star", minPoints: 700, maxPoints: 1499, badgeColor: "bg-purple-100 text-purple-800 border-purple-400", icon: "⭐" },
  { tierNumber: 4, levelName: "Community Champion", minPoints: 1500, maxPoints: 2999, badgeColor: "bg-amber-100 text-amber-800 border-amber-400", icon: "🏆" },
  { tierNumber: 5, levelName: "Pulse Grandmaster", minPoints: 3000, maxPoints: 99999, badgeColor: "bg-gradient-to-r from-rose-500 via-purple-500 to-indigo-500 text-white border-transparent shadow-md", icon: "👑" },
];

export function getTierForPoints(points: number): TierInfo {
  for (let i = TIERS.length - 1; i >= 0; i--) {
    if (points >= TIERS[i].minPoints) return TIERS[i];
  }
  return TIERS[0];
}

export function tierProgress(points: number): number {
  const tier = getTierForPoints(points);
  if (tier.tierNumber === TIERS.length) return 100;
  const span = tier.maxPoints - tier.minPoints + 1;
  return Math.min(100, Math.max(0, Math.round(((points - tier.minPoints) / span) * 100)));
}
