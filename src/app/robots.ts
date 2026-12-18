import type { MetadataRoute } from "next";

// Static metadata routes: exportable to GitHub Pages and cached forever on a server.
export const dynamic = "force-static";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://nova.hyper.co.ke";

export default function robots(): MetadataRoute.Robots {
  return {
    // Discover and its detail/category links are public, age-classified SEO pages.
    rules: [{ userAgent: "*", allow: ["/", "/discover/", "/discover/pornstars/", "/discover/video/"] }],
    sitemap: [`${siteUrl}/sitemap.xml`, `${siteUrl}/video-sitemap.xml`],
    host: siteUrl,
  };
}
