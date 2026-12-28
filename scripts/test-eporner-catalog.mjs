import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CATALOG_LIMITS,
  cleanCategories,
  cleanPerformers,
  cleanVideo,
  cleanVideos,
  matchesPerformer,
} from "./fetch-eporner-catalog.mjs";
import { buildVideoSitemap, externalVideoSitemapEntries } from "./generate-discover-sitemaps.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let failures = 0;
const check = (label, condition) => {
  console.log(`${condition ? "PASS" : "FAIL"}  ${label}`);
  if (!condition) failures += 1;
};

const id = "AbCdEf12345";
const performer = {
  id: 3465,
  name: "Angela White",
  url: "https://www.eporner.com/pornstar/angela-white-umh5v/",
  gender: "female",
  videos: 514,
  photos: 6823,
};
const category = {
  id: 16,
  name: "Outdoor",
  slug: "outdoor",
  url: "https://www.eporner.com/cat/outdoor/",
};
const video = {
  id,
  title: "A validated external listing",
  keywords: "outdoor, validated",
  views: 1200,
  rate: "4.50",
  url: `https://www.eporner.com/video-${id}/validated-listing/`,
  embed: `https://www.eporner.com/embed/${id}/`,
  added: "2026-12-18 10:00:00",
  length_sec: 95,
  length_min: "1:35",
  categories: [category],
  pornstars: [performer],
  default_thumb: {
    size: "medium",
    width: 240,
    height: 135,
    src: "https://static-ca-cdn.eporner.com/thumbs/validated.jpg",
  },
};

check("directory refresh retains the established 100-performer bound", CATALOG_LIMITS.directoryMax === 100 && CATALOG_LIMITS.directoryPages * CATALOG_LIMITS.directoryPageSize === 100);
check("general listing and category refreshes are bounded", CATALOG_LIMITS.listings === 36 && CATALOG_LIMITS.categories === 30);
const packageJson = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
const workflow = readFileSync(path.join(root, ".github/workflows/nextjs.yml"), "utf8");
check("normal npm builds explicitly enable the catalog refresh", ["predev", "prebuild"].every((script) => packageJson.scripts[script]?.includes("EPORNER_SITEMAP_ONLINE=1 node scripts/fetch-eporner-catalog.mjs")));
check("the Pages workflow explicitly enables the catalog refresh", workflow.includes("EPORNER_SITEMAP_ONLINE=1 node scripts/fetch-eporner-catalog.mjs"));
check("the Pages workflow schedules a daily static refresh", /schedule:\s*\n\s*- cron:/.test(workflow));
check("the Pages workflow fails an empty online acquisition before deployment", workflow.includes("export EPORNER_CATALOG_REQUIRE_SNAPSHOT=1") && workflow.includes("EPORNER_SITEMAP_ONLINE=1 node scripts/generate-eporner-seo.mjs"));
check("the Pages workflow accepts an optional provider proxy", workflow.includes("vars.NEXT_PUBLIC_EPORNER_API_BASE"));
check("the offline override remains documented", readFileSync(path.join(root, ".env.example"), "utf8").includes("OFFLINE always wins"));
check("a complete API video is normalized without inventing URLs", cleanVideo(video)?.id === id && cleanVideo(video)?.url === video.url && cleanVideo(video)?.embed === video.embed);
check("invalid video IDs are rejected", cleanVideo({ ...video, id: "not-a-video-id" }) === null);
check("a source URL for another video is rejected", cleanVideo({ ...video, url: `https://www.eporner.com/video-AbCdEf67890/other/` }) === null);
check("an off-site player URL is rejected", cleanVideo({ ...video, embed: "https://media.example.test/embed/AbCdEf12345/" }) === null);
check("a non-HTTPS external player is rejected", cleanVideo({ ...video, embed: "http://www.eporner.com/embed/AbCdEf12345/" }) === null);
check("an incomplete video without a player is rejected", cleanVideo({ ...video, embed: "" }) === null);
check("duplicate video IDs are collapsed", cleanVideos([video, video]).length === 1);
check("a listing worded as a minor or rape never enters the catalog", cleanVideo({ ...video, title: "abg esemaa kesakitan banget" }) === null && cleanVideo({ ...video, keywords: "outdoor, schoolgirl" }) === null && cleanVideo({ ...video, categories: [{ ...category, name: "Schoolgirl", slug: "schoolgirl" }] }) === null);
check("an ordinary listing still passes the wording check", cleanVideo(video)?.id === id && cleanVideos([video, { ...video, id: "AbCdEf12346", title: "Schoolgirl" }]).length === 1);
check("excluded category slugs are not refreshed", cleanCategories([{ ...category, id: 0, name: "Teen", slug: "teens", url: "https://www.eporner.com/cat/teens/" }]).length === 0);
check("category slugs are deduplicated", cleanCategories([category, category]).length === 1);
check("the checked-in directory remains exactly 100 valid records", cleanPerformers(JSON.parse(readFileSync(path.join(root, "data/eporner-performers.json"), "utf8")).performers).length === 100);
check("exact performer IDs match tagged listings", matchesPerformer(video, performer));
check("same-name but different-ID results do not match", matchesPerformer({ ...video, pornstars: [{ ...performer, id: performer.id + 1 }] }, performer) === false);
check("unrelated search results do not match", matchesPerformer({ ...video, pornstars: [] }, performer) === false);

const entries = externalVideoSitemapEntries({ listings: [video] });
check("validated external records produce one real query-route entry", entries.length === 1 && entries[0].pagePath === `/discover/video/?id=${id}`);
const xml = buildVideoSitemap({ videos: entries });
check("external video sitemap includes first-party page, source, and player URLs", xml.includes(`/discover/video/?id=${id}`) && xml.includes(video.url) && xml.includes(video.embed));
check("external entries never become curated permanent video slugs", !xml.includes(`/discover/video/${id}/`));
check("non-video and off-site page paths are not advertised", buildVideoSitemap({ videos: [{ ...entries[0], pagePath: "/discover/pornstars/" }] }) === "" && buildVideoSitemap({ videos: [{ ...entries[0], pagePath: "//example.test/discover/video/" }] }) === "");
check("sitemap URLs preserve an optional site base path", buildVideoSitemap({ siteUrl: "https://example.test/novasocial", videos: entries }).includes("https://example.test/novasocial/discover/video/"));
check("malformed external records are omitted", externalVideoSitemapEntries({ listings: [{ ...video, url: "https://example.test/not-approved" }] }).length === 0);
check("unrelated profile listings are omitted", externalVideoSitemapEntries({ performerProfiles: [{ ...performer, listings: [{ ...video, pornstars: [] }] }] }).length === 0);
check("empty external snapshots do not produce an empty urlset", externalVideoSitemapEntries({}).length === 0 && buildVideoSitemap({ videos: [] }) === "");

if (failures) process.exit(1);
console.log("\nAll external catalog snapshot checks passed.");
