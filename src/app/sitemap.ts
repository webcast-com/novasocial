import type { MetadataRoute } from "next";

// Static metadata routes: exportable to GitHub Pages and cached forever on a server.
export const dynamic = "force-static";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://nova.hyper.co.ke";

export default function sitemap(): MetadataRoute.Sitemap {
  return [
    { url: `${siteUrl}/`, changeFrequency: "daily", priority: 1 },
    { url: `${siteUrl}/join`, changeFrequency: "weekly", priority: 0.8 },
  ];
}
