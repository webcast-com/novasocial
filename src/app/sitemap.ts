import type { MetadataRoute } from "next";
import { getDiscoverCategories, getDiscoverVideos } from "@/lib/discover/catalog";
import { epornerCategoryPath, getEpornerCategories } from "@/lib/eporner/category-catalog";
import { epornerPerformerPath, getEpornerPerformers } from "@/lib/eporner/performer-catalog";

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

  const performerProfiles: MetadataRoute.Sitemap = getEpornerPerformers().map((performer) => ({
    url: `${siteUrl}${epornerPerformerPath(performer.id)}`,
    changeFrequency: "monthly",
    priority: 0.5,
  }));

  const externalCategories: MetadataRoute.Sitemap = [
    { url: `${siteUrl}/discover/external/category/`, changeFrequency: "weekly", priority: 0.5 },
    ...getEpornerCategories().map((category) => ({
      url: `${siteUrl}${epornerCategoryPath(category.slug)}`,
      changeFrequency: "weekly" as const,
      priority: 0.45,
    })),
  ];

  return [...publicRoutes, ...categories, ...videos, ...performerProfiles, ...externalCategories];
}
