import type { MetadataRoute } from "next";
import { readFileSync } from "node:fs";
import path from "node:path";

// Static metadata routes: exportable to GitHub Pages and cached forever on a server.
export const dynamic = "force-static";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://nova.hyper.co.ke";

function hasVideoSitemap(): boolean {
  try {
    return readFileSync(path.join(process.cwd(), "public/video-sitemap.xml"), "utf8").includes("<url>");
  } catch {
    return false;
  }
}

export default function robots(): MetadataRoute.Robots {
  const sitemaps = [`${siteUrl}/sitemap.xml`];
  // The video sitemap is optional until at least one complete video entry exists.
  if (hasVideoSitemap()) sitemaps.push(`${siteUrl}/video-sitemap.xml`);
  return {
    // Discover and its detail/category links are public, age-classified SEO pages.
    rules: [{ userAgent: "*", allow: ["/", "/discover/", "/discover/external/", "/discover/pornstars/", "/discover/video/"] }],
    sitemap: sitemaps,
    host: siteUrl,
  };
}
