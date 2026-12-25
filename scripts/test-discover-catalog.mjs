import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildSitemapData, buildVideoSitemap, seoTitle, sitemapLastmod } from "./generate-discover-sitemaps.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let failures = 0;
const check = (label, condition) => {
  console.log(`${condition ? "PASS" : "FAIL"}  ${label}`);
  if (!condition) failures += 1;
};
const read = (relativePath) => readFileSync(path.join(root, relativePath), "utf8");

const catalog = JSON.parse(read("data/discover-videos.json"));
const videoPage = read("src/components/discover/CuratedVideoPage.tsx");
const categoryPage = read("src/components/discover/CuratedCategoryPage.tsx");
const curatedVideoPage = read("src/components/discover/CuratedVideoPage.tsx");
const discoverIndex = read("src/components/discover/CuratedDiscoverIndex.tsx");
const rootLayout = read("src/app/layout.tsx");
const media = read("src/components/discover/AgeGatedMedia.tsx");
const curatedCard = read("src/components/discover/CuratedVideoCard.tsx");
const sitemap = read("src/app/sitemap.ts");
const importer = read("scripts/import-discover-catalog.mjs");
const generator = read("scripts/generate-discover-sitemaps.mjs");
const llms = read("public/llms.txt");

check("curated catalog JSON has a videos array", Array.isArray(catalog.videos));
check("approved catalog importer validates and merges records", importer.includes("sourceUrl must be HTTPS") && importer.includes("new Map(current.videos"));
check("importer makes no network calls", !importer.includes("fetch("));
check("video detail pages are generated as static routes from catalog slugs", generator.includes("writeStaticPages(videos)") && generator.includes("getDiscoverVideo"));
check("generated video pages carry specific metadata, canonical URLs, hreflang, and og:url", generator.includes("canonical: `/discover/video/${video.slug}/`") && generator.includes('"x-default": `/discover/video/${video.slug}/`') && generator.includes("openGraph: { url: `${SITE_URL}/discover/video/${video.slug}/` }") && generator.includes("export const metadata: Metadata"));
check("video pages include server-rendered VideoObject and breadcrumb structured data", videoPage.includes('"@type": "VideoObject"') && videoPage.includes("breadcrumbListJsonLd") && videoPage.includes("application/ld+json"));
check("curated VideoObject JSON-LD advertises the real thumbnail", videoPage.includes("thumbnailUrl: [video.thumbnailUrl]") && !videoPage.includes('thumbnailUrl: [`${siteUrl}/discover-preview-gated.svg`'));
check("external VideoObject JSON-LD prefers the provider thumbnail over the gated SVG", read("src/components/EpornerStaticVideo.tsx").includes("video.default_thumb?.src || siteUrlForPath") && read("scripts/lib/eporner-static.mjs").includes("video.default_thumb?.src || absoluteUrl"));
check("root emits WebSite and Organization JSON-LD", rootLayout.includes('"@type": "Organization"') && rootLayout.includes('"@type": "WebSite"') && rootLayout.includes("application/ld+json"));
check("root llms.txt describes the site and key pages", llms.includes("# VibePulse") && llms.includes("/discover/pornstars/") && llms.includes("/sitemap.xml") && llms.includes("photo counts only"));
const shortSeoTitle = seoTitle("TV video category and results (18+)", "TV adult videos and related pages (18+) | VibePulse");
const longSeoTitle = seoTitle("A very long curated adult video listing title that should be clipped to fit the search title display recommendation", "Video title | VibePulse");
check("generated page title helper keeps titles between 50 and 60 characters", shortSeoTitle.length >= 50 && shortSeoTitle.length <= 60 && longSeoTitle.length >= 50 && longSeoTitle.length <= 60);
check("hreflang helper emits English and x-default alternates", read("src/lib/seo/metadata.ts").includes('return { en: url, "x-default": url }'));
check("Discover target metadata titles include primary keywords and VibePulse", ["src/app/(app)/discover/page.tsx", "src/app/(app)/discover/pornstars/page.tsx", "src/app/(app)/discover/pornstars/profile/page.tsx", "src/app/(app)/discover/video/page.tsx"].every((file) => read(file).includes("title: { absolute:")));
check("Discover static page metadata declares og:url", ["src/app/(app)/discover/page.tsx", "src/app/(app)/discover/pornstars/page.tsx", "src/app/(app)/discover/pornstars/profile/page.tsx", "src/app/(app)/discover/video/page.tsx"].every((file) => read(file).includes("openGraph: { url: siteUrlForPath(")));
check("Discover index and category pages emit BreadcrumbList JSON-LD", discoverIndex.includes("breadcrumbListJsonLd") && categoryPage.includes("breadcrumbListJsonLd"));
check("category pages are generated and link curated records", generator.includes("const categories = new Map()") && generator.includes("CuratedCategoryPage") && categoryPage.includes("CuratedVideoCard"));
check("thumbnails render only after age confirmation", media.includes("localStorage.getItem(AGE_KEY)") && media.includes("confirmed ? (") && media.includes("<img src={src}"));
check("curated cards use the shared visual treatment and age-gated images", curatedCard.includes("eporner-video-card") && curatedCard.includes("AgeGatedImage") && curatedCard.includes("More like this") && !curatedCard.includes("<img src={video.thumbnailUrl}"));
check("embedded playback only renders after age confirmation", media.includes("if (!confirmed)") && media.includes("<iframe"));
check("site sitemap includes curated category and video routes", sitemap.includes("getDiscoverCategories()") && sitemap.includes("getDiscoverVideos()") && sitemap.includes("/discover/category/${category.slug}/"));
check("curated category and video pages link into the performer directory", categoryPage.includes("/discover/pornstars/") && curatedVideoPage.includes("/discover/pornstars/"));
check("sitemap generator does not request external catalog APIs", !generator.includes("fetch("));

const testRecord = {
  slug: "curated-example",
  title: 'A <title> & "quoted"',
  description: "Curated description & details.",
  categories: ["Sample & category"],
  thumbnailUrl: "https://media.example.test/thumb.jpg?x=1&y=2",
  sourceUrl: "https://source.example.test/video/1",
  sourceName: "Sample approved source",
  playerUrl: "https://media.example.test/embed/1",
  publishedAt: "2026-12-17",
  durationSeconds: 95,
  tags: ["sample", "curated"],
};
const xml = buildVideoSitemap({ siteUrl: "https://nova.hyper.co.ke", videos: [testRecord] });
check("generated video sitemap points to the first-party page", xml.includes("https://nova.hyper.co.ke/discover/video/curated-example/"));
check("generated video sitemap escapes curated metadata", xml.includes("A &lt;title&gt; &amp; &quot;quoted&quot;") && xml.includes("Curated description &amp; details."));
check("video sitemap advertises the real image thumbnail instead of the age-gated SVG", xml.includes("https://media.example.test/thumb.jpg?x=1&amp;y=2") && !xml.includes("discover-preview-gated.svg"));
check("video sitemap advertises player_loc and never an HTML page as content_loc", xml.includes("<video:player_loc>") && !xml.includes("<video:content_loc>"));
check("video entries without a real image thumbnail are not emitted", buildVideoSitemap({ videos: [{ ...testRecord, thumbnailUrl: undefined }] }) === "");
check("video sitemap advertises the page's own content date as lastmod", xml.includes("<lastmod>2026-12-17</lastmod>"));
check("lastmod normalizes provider and ISO timestamps to YYYY-MM-DD", sitemapLastmod("2024-03-05 14:30:00") === "2024-03-05" && sitemapLastmod("2026-12-17T00:00:00.000Z") === "2026-12-17" && sitemapLastmod("not-a-date") === "" && sitemapLastmod(undefined) === "");
check("main sitemap stamps snapshot pages with the refresh date, not the build date", sitemap.includes("snapshotLastModified") && sitemap.includes("catalog.generatedAt && Number.isFinite(Date.parse(catalog.generatedAt))"));
check("curated category lastmod follows the newest video in the category", sitemap.includes("lastModified: new Date(newestPublished)"));
const routes = buildSitemapData({
  siteUrl: "https://nova.hyper.co.ke",
  categories: ["Sample & category"],
  videos: [testRecord],
  performers: [{ id: 4211 }],
});
check("sitemap generator emits own category, video, and permanent performer URLs", routes.categoryUrls[0]?.url === "https://nova.hyper.co.ke/discover/category/sample-category/" && routes.videoUrls[0] === "https://nova.hyper.co.ke/discover/video/curated-example/" && routes.performerUrls[0] === "https://nova.hyper.co.ke/discover/pornstars/profile/4211/");
const externalVideoXml = buildVideoSitemap({
  siteUrl: "https://nova.hyper.co.ke",
  videos: [{ ...testRecord, slug: undefined, pagePath: "/discover/video/?id=AbCdEf12345" }],
});
check("external performer videos can enter video sitemap by internal player URL", externalVideoXml.includes("https://nova.hyper.co.ke/discover/video/?id=AbCdEf12345"));
check("empty video catalogs do not produce an empty urlset", buildVideoSitemap({ videos: [] }) === "");
check("incomplete video entries are not emitted", buildVideoSitemap({ videos: [{ ...testRecord, playerUrl: undefined }] }) === "");
const videoSitemapPath = path.join(root, "public/video-sitemap.xml");
check("published video sitemap is absent or contains URL entries", !existsSync(videoSitemapPath) || read("public/video-sitemap.xml").includes("<url>"));

if (failures) process.exit(1);
console.log("\nAll curated Discover catalog checks passed.");
