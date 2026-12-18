import type { MetadataRoute } from "next";

// Static metadata routes: exportable to GitHub Pages and cached forever on a server.
export const dynamic = "force-static";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL ?? "https://nova.hyper.co.ke";

export default function robots(): MetadataRoute.Robots {
  return {
    // /discover is the age-gated external (Eporner) browser — keep crawlers out.
    rules: [{ userAgent: "*", allow: "/", disallow: "/discover/" }],
    sitemap: `${siteUrl}/sitemap.xml`,
    host: siteUrl,
  };
}
