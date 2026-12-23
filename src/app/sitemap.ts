import type { MetadataRoute } from "next";
import { getDiscoverCategories, getDiscoverVideos } from "@/lib/discover/catalog";
import { epornerCategoryPath, getEpornerCategories } from "@/lib/eporner/category-catalog";
import { epornerPerformerPath, getEpornerPerformers } from "@/lib/eporner/performer-catalog";
import { getStaticCatalog } from "@/lib/eporner/server-catalog";
import { browsePath, externalCategoryPath, externalVideoPath, keywordPath, sortPath, STATIC_SORT_ORDERS } from "@/lib/eporner/static-routes";
import { getSiteUrl } from "@/lib/seo/jsonld";
import { siteUrlForPath } from "@/lib/seo/metadata";

const siteUrl = getSiteUrl();

export const dynamic = "force-static";

const EXCLUDED_CATEGORIES = new Set(["teens", "teen"]);

export default function sitemap(): MetadataRoute.Sitemap {
  const catalog = getStaticCatalog();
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
    url: siteUrlForPath(route.path ? `/${route.path}/` : "/"),
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));
  const categories: MetadataRoute.Sitemap = getDiscoverCategories().map((category) => ({
    url: siteUrlForPath(`/discover/category/${category.slug}/`),
    changeFrequency: "weekly",
    priority: 0.6,
  }));
  const videos: MetadataRoute.Sitemap = getDiscoverVideos().map((video) => ({
    url: siteUrlForPath(`/discover/video/${video.slug}/`),
    lastModified: new Date(video.publishedAt),
    changeFrequency: "monthly",
    priority: 0.7,
  }));

  const performerRecords = catalog.performers.length ? catalog.performers : getEpornerPerformers();
  const performerProfiles: MetadataRoute.Sitemap = performerRecords.map((performer) => ({
    url: `${siteUrl}${epornerPerformerPath(performer.id)}`,
    changeFrequency: "monthly",
    priority: 0.5,
  }));

  const externalCategoryRecords = (catalog.categories.length ? catalog.categories : getEpornerCategories())
    .filter((category) => !EXCLUDED_CATEGORIES.has(category.slug));
  const externalCategories: MetadataRoute.Sitemap = [
    { url: siteUrlForPath("/discover/external/category/"), changeFrequency: "weekly", priority: 0.5 },
    ...externalCategoryRecords.map((category) => ({
      url: siteUrlForPath(epornerCategoryPath(category.slug)),
      changeFrequency: "weekly" as const,
      priority: 0.45,
    })),
    ...catalog.categories.flatMap((category) => category.pages
      .filter((page) => page.page > 1 && page.videos.length > 0 && !EXCLUDED_CATEGORIES.has(category.slug))
      .map((page) => ({
        url: siteUrlForPath(externalCategoryPath(category.slug, page.page)),
        changeFrequency: "weekly" as const,
        priority: 0.4,
      }))),
    { url: siteUrlForPath(browsePath()), changeFrequency: "weekly", priority: 0.5 },
    ...externalCategoryRecords.map((category) => ({
      url: siteUrlForPath(browsePath(category.slug)),
      changeFrequency: "weekly" as const,
      priority: 0.45,
    })),
  ];

  const externalVideos: MetadataRoute.Sitemap = catalog.videos.map((video) => ({
    url: siteUrlForPath(externalVideoPath(video.id)),
    changeFrequency: "monthly",
    priority: 0.65,
  }));
  const sortRoutes: MetadataRoute.Sitemap = STATIC_SORT_ORDERS
    .filter((order) => (catalog.sorts[order.value]?.length ?? 0) > 0)
    .map((order) => ({
      url: siteUrlForPath(sortPath(order.value)),
      changeFrequency: "daily" as const,
      priority: 0.55,
    }));

  const keywordPages: MetadataRoute.Sitemap = catalog.keywordPages.map((page) => ({
    url: siteUrlForPath(keywordPath(page.slug)),
    // Every build picks the videos again, so search engines should look again as well.
    ...(catalog.generatedAt ? { lastModified: catalog.generatedAt } : {}),
    changeFrequency: "daily",
    priority: 0.6,
  }));

  const entries = [...publicRoutes, ...categories, ...videos, ...performerProfiles, ...externalCategories, ...keywordPages, ...externalVideos, ...sortRoutes];
  const seen = new Set<string>();
  return entries.filter((entry) => {
    if (seen.has(entry.url)) return false;
    seen.add(entry.url);
    return true;
  });
}
