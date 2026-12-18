import type { MetadataRoute } from "next";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

// Static metadata routes: exportable to GitHub Pages and cached forever on a server.
export const dynamic = "force-static";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://nova.hyper.co.ke";

export default function sitemap(): MetadataRoute.Sitemap {
  // Public app routes (the `(app)` route group — every tab is a real page
  // now). Private/admin surfaces (`/messages`, `/rules`, `/auth`) remain out
  // of the sitemap, as does `/profile`. Discover video/category URLs are
  // linked from its client-rendered catalog and video detail pages.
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
    { path: "analytics", priority: 0.5, changeFrequency: "monthly" },
  ];

  const publicRoutes: MetadataRoute.Sitemap = routes.map((route) => ({
    url: route.path ? `${siteUrl}/${route.path}/` : `${siteUrl}/`,
    changeFrequency: route.changeFrequency,
    priority: route.priority,
  }));

  const generatedDataPath = path.join(process.cwd(), ".generated", "eporner-sitemap-data.json");
  if (!existsSync(generatedDataPath)) return publicRoutes;

  try {
    const generated = JSON.parse(readFileSync(generatedDataPath, "utf8")) as {
      categoryUrls?: Array<{ url: string }>;
    };
    const categoryRoutes: MetadataRoute.Sitemap = (generated.categoryUrls ?? []).map(({ url }) => ({
      url,
      changeFrequency: "weekly",
      priority: 0.5,
    }));
    return [...publicRoutes, ...categoryRoutes];
  } catch {
    return publicRoutes;
  }
}
