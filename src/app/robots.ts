import type { MetadataRoute } from "next";
import { readFileSync } from "node:fs";
import path from "node:path";
import { getSiteUrl, siteUrlForPath } from "@/lib/seo/jsonld";

// Static metadata routes: exportable to GitHub Pages and cached forever on a server.
export const dynamic = "force-static";

function hasVideoSitemap(): boolean {
  try {
    return readFileSync(path.join(process.cwd(), "public/video-sitemap.xml"), "utf8").includes("<url>");
  } catch {
    return false;
  }
}

export default function robots(): MetadataRoute.Robots {
  const sitemaps = [siteUrlForPath("/sitemap.xml")];
  // The video sitemap is optional until at least one complete video entry exists.
  if (hasVideoSitemap()) sitemaps.push(siteUrlForPath("/video-sitemap.xml"));
  return {
    // Discover and its detail/category links are public, age-classified SEO pages.
    rules: [{ userAgent: "*", allow: ["/", "/discover/", "/discover/external/", "/discover/pornstars/", "/discover/video/"] }],
    sitemap: sitemaps,
    host: getSiteUrl(),
  };
}
