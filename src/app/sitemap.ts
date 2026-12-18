import type { MetadataRoute } from "next";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { getDiscoverCategories, getDiscoverVideos } from "@/lib/discover/catalog";

export const dynamic = "force-static";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://nova.hyper.co.ke";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes: Array<{ path: string; priority: number; changeFrequency: "daily" | "weekly" | "monthly" }> = [
    { path: "", priority: 1, changeFrequency: "daily" },
    { path: "join", priority: 0.8, changeFrequency: "weekly" },
    { path: "reels", priority: 0.7, changeFrequency: "weekly" },
    { path: "leaderboard", priority: 0.7, changeFrequency: "weekly" },
    { path: "quests", priority: 0.7, changeFrequency: "weekly" },
    { path: "chat", priority: 0.6, changeFrequency: "weekly" },
    { path: "ideas", priority: 0.6, changeFrequency: "weekly" },
    { path: "live", priority: 0.6, changeFrequency: "weekly" },
    { path: "rewards", priority: 0.6, changeFrequency: "weekly" },
    { path: "referrals", priority: 0.5, changeFrequency: "weekly" },
    { path: "timeline", priority: 0.5, changeFrequency: "weekly" },
    { path: "discover", priority: 0.6, changeFrequency: "daily" },
    { path: "discover/pornstars", priority: 0.55, changeFrequency: "daily" },
    { path: "analytics", priority: 0.5, changeFrequency: "monthly" },
  ];

  const publicRoutes: MetadataRoute.Sitemap = routes.map((route) => ({
    url: route.path ? `${siteUrl}/${route.path}/` : `${siteUrl}/`,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
  const categories: MetadataRoute.Sitemap = getDiscoverCategories().map((category) => ({
    url: `${siteUrl}/discover/category/${category.slug}/`,
    changeFrequency: "weekly",
    priority: 0.6,
  }));
  const videos: MetadataRoute.Sitemap = getDiscoverVideos().map((video) => ({
    url: `${siteUrl}/discover/video/${video.slug}/`,
    lastModified: new Date(video.publishedAt),
    changeFrequency: "monthly",
    priority: 0.7,
  }));

  let externalSnapshot: { generatedAt?: string; performers?: Array<{ id: number }> } = {};
  const snapshotPath = path.join(process.cwd(), ".generated/eporner-performer-snapshot.json");
  if (existsSync(snapshotPath)) {
    try {
      externalSnapshot = JSON.parse(readFileSync(snapshotPath, "utf8")) as typeof externalSnapshot;
    } catch {
      // A stale snapshot must not break the public sitemap.
    }
  }
  const performerProfiles: MetadataRoute.Sitemap = (externalSnapshot.performers ?? [])
    .filter((performer) => Number.isInteger(performer.id) && performer.id > 0)
    .map((performer) => ({
      url: `${siteUrl}/discover/pornstars/profile/?id=${performer.id}`,
      ...(externalSnapshot.generatedAt ? { lastModified: new Date(externalSnapshot.generatedAt) } : {}),
      changeFrequency: "monthly",
      priority: 0.5,
    }));

  return [...publicRoutes, ...categories, ...videos, ...performerProfiles];
}
