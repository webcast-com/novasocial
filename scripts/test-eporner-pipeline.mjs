#!/usr/bin/env node
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { gzipSync } from "node:zlib";
import {
  HUB_MAX_REQUESTS_DEFAULT,
  HUB_PAGE_SIZE,
  KEYWORD_PAGES,
  addVideoToIndex,
  createVideoIndex,
  fetchHubRounds,
  fetchKeywordPages,
  readRequestBudget,
  readSortOrders,
} from "./generate-eporner-seo.mjs";
import { emptyRouteModules } from "./build-eporner-static.mjs";
import { inlineCriticalCss } from "./inline-critical-css.mjs";
import { auditClientBundle } from "./lib/client-bundle.mjs";
import { cleanPerformers } from "./fetch-eporner-catalog.mjs";
import { absoluteUrl, getSiteUrl, normalizeBasePath } from "./lib/site-url.mjs";
import { mergeSitemap, routeFileExists, updateRobots, SITE_URL } from "./lib/eporner-static.mjs";
import { loadSiteModule } from "./lib/site-module.mjs";

let passed = 0;
function check(name, condition) {
  assert.ok(condition, name);
  passed += 1;
  console.log(`PASS  ${name}`);
}

function video(id, title = `Fixture ${id}`) {
  return {
    id,
    title,
    keywords: "fixture",
    views: 10,
    rate: "4.50",
    url: `https://www.eporner.com/video-${id}/`,
    added: "2026-01-01 00:00:00",
    length_sec: 60,
    length_min: "1:00",
    embed: `https://www.eporner.com/embed/${id}/`,
    categories: [],
    pornstars: [],
  };
}

const first = video("abcdefghijk");
const second = video("abcdefghijl");

// Exercise the actual browser-side TypeScript helpers.
const { LIVE_CATALOG_REFRESH_MS, mergeLiveVideos, normalizeLiveVideos } = await loadSiteModule("live-catalog");
const { cleanKeyword, describesAbuse, keywordKey, pickForKeyword, unfitToFeature } = await loadSiteModule("reel-keywords");
const { formatAddedAgo } = await loadSiteModule("client");

check("SEO page and request constants remain bounded", HUB_PAGE_SIZE === 60 && HUB_MAX_REQUESTS_DEFAULT === 220);
check("OpenAPI supplies all supported sort orders", readSortOrders().length === 7 && readSortOrders().includes("top-monthly"));
check("malformed request budgets fall back safely", readRequestBudget("not-a-number") === HUB_MAX_REQUESTS_DEFAULT && readRequestBudget("2.9") === 2);
check("browser live refresh is bounded to five minutes", LIVE_CATALOG_REFRESH_MS === 5 * 60 * 1000);
check("live provider rows are validated and deduplicated", normalizeLiveVideos([first, first, { ...first, id: `${first.id}extra` }]).length === 1);
const flaggedLive = {
  ...first,
  id: "abcdefghijm",
  title: "abg esemaa kesakitan",
  url: "https://www.eporner.com/video-abcdefghijm/",
  embed: "https://www.eporner.com/embed/abcdefghijm/",
};
check("live provider rows worded as a minor or rape are left out", normalizeLiveVideos([first, flaggedLive]).map((item) => item.id).join(",") === first.id);
const clientSource = await readFile(new URL("../src/lib/eporner/client.ts", import.meta.url), "utf8");
check("every provider search result passes the wording check before it is shown", clientSource.includes("describesAbuse") && clientSource.includes("filter((video) => !describesAbuse(video))"));
const serverCatalogSource = await readFile(new URL("../src/lib/eporner/server-catalog.ts", import.meta.url), "utf8");
check("a listing worded as a minor or rape is dropped even when an older snapshot holds it", serverCatalogSource.includes("describesAbuse(value)"));
check("live merge puts new results first and retains fallback", mergeLiveVideos([second], [first], 2).map((item) => item.id).join(",") === `${second.id},${first.id}`);
check("live merge honors its display cap", mergeLiveVideos([second], [first], 1).length === 1 && mergeLiveVideos([second], [first], 0).length === 0);

// The site skips an unusable entry of the keyword file without a word, so name it here.
const featured = JSON.parse(await readFile(new URL("../data/featured-keywords.json", import.meta.url), "utf8"));
const unusableKeywords = featured.keywords.filter(
  (keyword, index) => index >= 12 || !cleanKeyword(String(keyword)) || featured.keywords.findIndex((other) => String(other).toLowerCase() === String(keyword).toLowerCase()) !== index,
);
check(`every featured keyword can be used${unusableKeywords.length ? `, except: ${unusableKeywords.join(", ")}` : ""}`, unusableKeywords.length === 0);
const categoryKeys = JSON.parse(await readFile(new URL("../data/eporner-categories.json", import.meta.url), "utf8")).categories.flatMap(({ name, slug }) => [keywordKey(name), keywordKey(slug)]);
const pageKeys = featured.pages.map((word) => keywordKey(cleanKeyword(String(word))));
const unusablePages = featured.pages.filter((_, index) => index >= KEYWORD_PAGES.words || !pageKeys[index] || categoryKeys.includes(pageKeys[index]) || pageKeys.indexOf(pageKeys[index]) !== index);
check(`every keyword page has a usable word that no category covers${unusablePages.length ? `, except: ${unusablePages.join(", ")}` : ""}`, unusablePages.length === 0);
check("featured rows hold 4 to 20 videos", Number.isInteger(featured.perRow) && featured.perRow >= 4 && featured.perRow <= 20);
check("wording that suggests a minor or rape is recognised in titles, tags and categories", ["16yo", "17 years old", "schoolgirl", "High School", "menor de edad", "anak SMA", "muridnya", "diperkosa", "violación"].every((title) => describesAbuse({ title })) && describesAbuse({ title: "Yoga", keywords: "yoga, underage" }) && describesAbuse({ title: "Yoga", categories: [{ name: "School" }] }));
check("barely 18, forced, leaked and secretly filmed stay out of what the site puts forward itself", ["Amateur teen", "18 years old", "18 años", "Barely Legal", "novinha", "Leaked video", "hidden, cam", "Forcefully taken", "She passed out", "ibu dan anak", "Baltasar Ebang", "Deepfake", "incest"].every((title) => unfitToFeature({ title }) && !describesAbuse({ title })) && unfitToFeature({ title: "Yoga", categories: [{ name: "Teen" }] }));
check("ordinary wording is left alone", ["Canteen", "kidding", "Older Men", "2018 year review", "60 FPS", "grape", "violin", "therapist", "10 years married", "Reinforced", "Workforce"].every((title) => !unfitToFeature({ title })));
check("a keyword finds its other endings but no longer words", [["Dance", "Belly dancing"], ["Stockings", "Black stocking"], ["Oil", "Oiled up"], ["Romantic", "ROMÁNTIC"]].every(([word, title]) => pickForKeyword([{ title }], word).length === 1) && [["Oil", "Boiling"], ["Gym", "Gymnastics"], ["Office", "Official"]].every(([word, title]) => pickForKeyword([{ title }], word).length === 0));
check("a keyword page puts titles with the word first and leaves out copies, refused and unrelated listings", pickForKeyword([{ title: "Stretching", keywords: "home, yoga" }, { title: "Yoga One" }, { title: "yoga  one!" }, { title: "Yoga teen" }, { title: "Cooking", keywords: "food" }], "Yoga").map((item) => item.title).join() === "Yoga One,Stretching");
check("a keyword page leaves AI videos out", pickForKeyword([{ title: "Yoga 1", categories: [{ name: "AI" }] }, { title: "Yoga 2", keywords: "ai, asian" }, { title: "Yoga with Ai Uehara", keywords: "asian, Yoga with Ai Uehara" }], "Yoga").map((item) => item.title).join() === "Yoga with Ai Uehara");
check("video ages read the provider's Central European time in winter and summer", formatAddedAgo("2026-01-10 12:30:00", Date.parse("2026-01-10T14:45:00Z")) === "3h ago" && formatAddedAgo("2026-07-15 14:00:00", Date.parse("2026-07-15T15:30:00Z")) === "3h ago" && formatAddedAgo("") === "");

const liveGridSource = await readFile(new URL("../src/components/EpornerLiveVideoGrid.tsx", import.meta.url), "utf8");
const homeSnapshotSource = await readFile(new URL("../src/components/EpornerHomeSnapshot.tsx", import.meta.url), "utf8");
const categoryRouteSource = await readFile(new URL("../src/app/(app)/discover/external/category/[slug]/page.tsx", import.meta.url), "utf8");
const staticCategorySource = await readFile(new URL("../src/components/EpornerStaticCategorySnapshot.tsx", import.meta.url), "utf8");
const performerPageSource = await readFile(new URL("../src/app/(app)/discover/pornstars/page.tsx", import.meta.url), "utf8");
check("homepage uses the live grid with the static snapshot as initial data", homeSnapshotSource.includes("EpornerLiveVideoGrid") && homeSnapshotSource.includes("initialVideos={videos}"));
check("homepage snapshot and live grid keep no section headlines or descriptions", !homeSnapshotSource.includes("External video snapshot") && !homeSnapshotSource.includes("Third-party catalog") && !homeSnapshotSource.includes("Validated listings captured") && !liveGridSource.includes("Popular snapshot listings") && !liveGridSource.includes("Live external catalog") && !liveGridSource.includes("build-time snapshot is shown"));
check("homepage snapshot section leads with the XXX videos headline", homeSnapshotSource.includes('<h2 className="text-2xl font-black text-white">XXX videos</h2>'));
const homePageSource = await readFile(new URL("../src/app/(app)/page.tsx", import.meta.url), "utf8");
check("homepage metadata keywords lead with the XXX videos headline wording", homePageSource.includes('["XXX videos", ...FEED_CATEGORIES'));
const appLayoutSource = await readFile(new URL("../src/app/(app)/layout.tsx", import.meta.url), "utf8");
check("homepage passes catalog performers into the snapshot section", appLayoutSource.includes("performers={catalog.performers}"));
const homePerformersSource = await readFile(new URL("../src/components/EpornerHomePerformers.tsx", import.meta.url), "utf8");
check("pornstars grid follows the video grid and links permanent profile routes", homeSnapshotSource.indexOf("<EpornerLiveVideoGrid") < homeSnapshotSource.indexOf(">Pornstars<") && homeSnapshotSource.includes("<EpornerHomePerformers") && homePerformersSource.includes("epornerPerformerPath(performer.id)") && homePerformersSource.includes("performers.slice(0, 24)"));
check("homepage performer cards resolve exact-ID listing thumbnails only after age confirmation", homePerformersSource.includes("resolvePerformerImages") && homePerformersSource.includes("if (!ageConfirmed") && homePerformersSource.includes("AgeGatedImage") && homePerformersSource.includes("useAgeConfirmation"));
check("homepage links keyword pages after the pornstars grid", homeSnapshotSource.indexOf("<EpornerHomePerformers") < homeSnapshotSource.indexOf("Trending keywords") && homeSnapshotSource.includes("keywordPath(page.slug)") && homeSnapshotSource.includes("keywordPages.slice(0, 24)") && appLayoutSource.includes("keywordPages={catalog.keywordPages}"));
const surpriseSource = await readFile(new URL("../src/components/KeywordSurpriseButton.tsx", import.meta.url), "utf8");
check("surprise button jumps to a random keyword page", surpriseSource.includes("Math.random") && surpriseSource.includes("keywordPath(slug)") && homeSnapshotSource.includes("<KeywordSurpriseButton"));
check("category chips show their listing counts", homeSnapshotSource.includes("category.totalCount.toLocaleString"));
check("homepage adds sort shortcuts after the keywords grid", homeSnapshotSource.indexOf("Trending keywords") < homeSnapshotSource.indexOf("Browse by sort") && homeSnapshotSource.includes("sortPath(order.value)") && appLayoutSource.includes("availableSorts"));
check("live grid polls only visible pages and preserves the age gate", liveGridSource.includes("setInterval") && liveGridSource.includes("document.hidden") && liveGridSource.includes("ageConfirmed={ageConfirmed}"));
const reelsSource = await readFile(new URL("../src/components/ReelsFeed.tsx", import.meta.url), "utf8");
check("reels, which play live clips, never link to a permanent page that may not exist", reelsSource.includes("href={legacyVideoPath(reel.id)}") && !reelsSource.includes("externalVideoPath"));
check("new live IDs use the working interactive detail route", liveGridSource.includes("legacyVideoPath(video.id)") && liveGridSource.includes("permanentIds.has(video.id)"));
check("interactive category routes keep JSON-LD without duplicate static cards", categoryRouteSource.includes("jsonLdOnly") && staticCategorySource.includes("if (jsonLdOnly)"));
check("interactive performer directory has no duplicate build-time section", performerPageSource.includes("return <EpornerPornstars />") && !performerPageSource.includes("EpornerStaticPerformerDirectory"));

const index = createVideoIndex();
addVideoToIndex(index, first, "one");
addVideoToIndex(index, first, "two");
check("global video IDs deduplicate while category membership is additive", index.size === 1 && index.get(first.id).cats.size === 2);

const performer = { id: 123, name: "Shared Name", url: "https://www.eporner.com/pornstar/shared-name/", gender: "female", videos: 1, photos: 2 };
check("same-name performers retain distinct exact-ID routes", cleanPerformers([performer, { ...performer, id: 124 }]).length === 2);

{
  let active = 0;
  let maxActive = 0;
  const calls = [];
  const byCategory = new Map([["one", []]]);
  const result = await fetchHubRounds({
    categories: [{ name: "One", slug: "one" }],
    byCategory,
    videoIndex: createVideoIndex(),
    pageSize: 2,
    budget: 5,
    api: async (_endpoint, params) => {
      active += 1;
      maxActive = Math.max(maxActive, active);
      calls.push(params.page);
      await new Promise((resolve) => setTimeout(resolve, 2));
      active -= 1;
      return { videos: params.page === "1" ? [first, second] : [video("abcdefghijm")], total_count: 3 };
    },
  });
  check("hub acquisition is sequential and stops after a short page", maxActive === 1 && result.spent === 2 && calls.join(",") === "1,2");
}

{
  let calls = 0;
  const result = await fetchHubRounds({
    categories: ["one", "two", "three", "four"].map((slug) => ({ name: slug, slug })),
    byCategory: new Map(),
    videoIndex: createVideoIndex(),
    pageSize: 2,
    budget: 3,
    api: async () => {
      calls += 1;
      return { videos: [first, second], total_count: 100 };
    },
  });
  check("hub request budget is a hard sequential cap", calls === 3 && result.spent === 3 && result.stopped.includes("budget"));
}

{
  let calls = 0;
  const result = await fetchHubRounds({
    categories: [{ name: "One", slug: "one" }],
    byCategory: new Map(),
    videoIndex: createVideoIndex(),
    pageSize: 2,
    budget: Number.NaN,
    api: async () => {
      calls += 1;
      return { videos: [first], total_count: 1 };
    },
  });
  check("an invalid direct budget cannot make acquisition unbounded", calls === 1 && result.spent === 1);
}

{
  let requestedPageSize = "";
  await fetchHubRounds({
    categories: [{ name: "One", slug: "one" }],
    byCategory: new Map(),
    videoIndex: createVideoIndex(),
    pageSize: 1000,
    budget: 1,
    api: async (_endpoint, params) => {
      requestedPageSize = params.per_page;
      return { videos: [] };
    },
  });
  check("hub page size cannot exceed the validated 60-row cap", requestedPageSize === String(HUB_PAGE_SIZE));
}

{
  const calls = [];
  const waits = [];
  const log = [];
  const videoIndex = createVideoIndex();
  const rows = (word, amount) => Array.from({ length: amount }, (_, index) => video(`${word}${String(index).padStart(11 - word.length, "0")}`, `${word} ${index}`));
  const replies = {
    Yoga: () => {
      if (calls.length === 1) throw Object.assign(new Error("HTTP 503"), { retryAfter: 7 });
      return { total_count: 5000, videos: [...rows("yoga", 80), { ...video("yogateen000", "Yoga refused"), categories: [{ id: 1, name: "Teen", slug: "teens" }] }] };
    },
    Rare: () => ({ total_count: KEYWORD_PAGES.matches - 1, videos: rows("rare", 80) }),
    Loose: () => ({ total_count: 5000, videos: [...rows("loose", KEYWORD_PAGES.videos - 1), ...rows("other", 80)] }),
    Down: () => { throw new Error("HTTP 500"); },
  };
  const pages = await fetchKeywordPages({
    words: ["Yoga", "yoga", "Massages", "Teen", "Rare", "Loose", "Down"],
    categories: [{ name: "Massage", slug: "massage" }],
    videoIndex,
    api: async (_endpoint, params) => {
      calls.push(params);
      return replies[params.query]();
    },
    wait: async (seconds) => waits.push(seconds),
    log: (line) => log.push(line),
  });
  check("only a word with plenty of usable videos gets a page", pages.length === 1 && pages[0].slug === "yoga" && pages[0].totalCount === 5000 && pages[0].videoIds.length === KEYWORD_PAGES.size);
  check("a keyword page's videos get pages of their own", videoIndex.size === KEYWORD_PAGES.size && pages[0].videoIds.every((id) => videoIndex.has(id)));
  check("a failed keyword search is tried again after the wait the provider asks for", calls.map((call) => call.query).join() === "Yoga,Yoga,Rare,Loose,Down,Down,Down" && waits.join() === "7,10,10");
  check("keyword pages leave low-quality uploads out", calls.every((call) => call.lq === "0" && call.order === "top-monthly"));
  check("the build log says why a word has no page", ["yoga", "Massages", "Teen", "Rare", "Loose", "Down"].every((word) => log.some((line) => line.includes(`no keyword page for "${word}"`))) && log.some((line) => line.includes('"Massage" category page')));
}

check("empty snapshots hide only routes without real params", emptyRouteModules({}).length === 3);
check("validated videos keep their permanent route", emptyRouteModules({ videos: [first] }).length === 2);
check("keyword pages keep their route", emptyRouteModules({ videos: [first], keywordPages: [{ slug: "yoga", videoIds: [first.id] }] }).length === 1);
check("validated continuations keep their nested route", emptyRouteModules({
  videos: [first],
  categories: [{ slug: "amateur", pages: [{ page: 2, videoIds: [first.id] }] }],
}).length === 1);

check("base path normalization accepts a missing leading slash", normalizeBasePath("novasocial/") === "/novasocial");
check("site URL path prefixes are preserved", getSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://example.test/novasocial" }) === "https://example.test/novasocial");
check("explicit base paths are added once", getSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://example.test", NEXT_PUBLIC_BASE_PATH: "/novasocial" }) === "https://example.test/novasocial");
check("an existing site path is not double-prefixed", getSiteUrl({ NEXT_PUBLIC_SITE_URL: "https://example.test/novasocial", NEXT_PUBLIC_BASE_PATH: "/novasocial" }) === "https://example.test/novasocial");
check("absolute URLs retain the deployment prefix", absoluteUrl("/discover/", { NEXT_PUBLIC_SITE_URL: "https://example.test/novasocial" }) === "https://example.test/novasocial/discover/");

{
  const outDir = await mkdtemp(path.join(tmpdir(), "novasocial-sitemap-"));
  try {
    const files = [
      "/",
      "/discover/video/",
      "/discover/pornstars/profile/",
      "/discover/external/category/amateur/",
      "/discover/external/category/amateur/page/2/",
      "/discover/external/video/abcdefghijk/",
    ];
    for (const route of files) {
      const file = path.join(outDir, ...route.split("/").filter(Boolean), "index.html");
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, "<html></html>");
    }
    const sitemapPath = path.join(outDir, "sitemap.xml");
    const queryVideo = `${absoluteUrl("/discover/video/")}?id=${first.id}`;
    const queryPerformer = `${absoluteUrl("/discover/pornstars/profile/")}?id=123`;
    const queryCategory = `${absoluteUrl("/discover/external/category/amateur/")}?page=2&order=latest`;
    const existing = [
      absoluteUrl("/"),
      absoluteUrl("/discover/missing/"),
      absoluteUrl("/discover/external/category/teens/"),
      queryVideo,
      queryPerformer,
      queryCategory.replace("&", "&amp;"),
      "https://outside.test/discover/",
    ];
    await writeFile(sitemapPath, `<?xml version="1.0"?><urlset>${existing.map((loc) => `<url><loc>${loc.replaceAll("&", "&amp;").replaceAll("&amp;amp;", "&amp;")}</loc></url>`).join("")}</urlset>`);
    const urls = await mergeSitemap(sitemapPath, [
      { path: "/discover/external/video/abcdefghijk/" },
      { path: "/discover/external/category/amateur/page/2/" },
      { path: "/discover/not-exported/" },
    ], { outDir });
    const xml = await readFile(sitemapPath, "utf8");
    check("sitemap keeps only file-backed permanent routes", xml.includes(absoluteUrl("/discover/external/video/abcdefghijk/")) && xml.includes(absoluteUrl("/discover/external/category/amateur/page/2/")) && !xml.includes("not-exported") && !xml.includes("missing"));
    check("sitemap excludes excluded categories and off-site URLs", !xml.includes("/teens/") && !xml.includes("outside.test"));
    check("valid legacy compatibility queries are preserved", xml.includes(queryVideo) && xml.includes(queryPerformer) && xml.includes("page=2") && xml.includes("order=latest"));
    check("sitemap returns unique URL keys", new Set(urls).size === urls.length && SITE_URL.length > 0);
    // Reading every page only to see that it exists once ended the live build with an out-of-memory crash.
    const unreadable = path.join(outDir, "unreadable", "index.html");
    await mkdir(path.dirname(unreadable));
    await writeFile(unreadable, "<html></html>", { mode: 0o000 });
    check("an exported page is found without being opened", (await routeFileExists(outDir, "/unreadable/")) && !(await routeFileExists(outDir, "/discover/")));
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

{
  const outDir = await mkdtemp(path.join(tmpdir(), "novasocial-critical-css-"));
  try {
    const assetDirectory = path.join(outDir, "_next/static/chunks");
    const indexPath = path.join(outDir, "index.html");
    const cssPath = path.join(assetDirectory, "app.css");
    const css = ".critical{color:red}.unused{color:blue}";
    await mkdir(assetDirectory, { recursive: true });
    await writeFile(cssPath, css);
    await writeFile(indexPath, '<!doctype html><html><head><link rel="stylesheet" href="/_next/static/chunks/app.css"><style>.inline{color:purple}</style></head><body><div class="critical">Hello</div><script>window.fixture = "unchanged";</script></body></html>');
    const first = await inlineCriticalCss({ outDir });
    const optimized = await readFile(indexPath, "utf8");
    const criticalLink = optimized.match(/<link\b[^>]*data-novasocial-critical-css[^>]*>/i)?.[0] || "";
    const criticalHref = criticalLink.match(/\bhref="([^"]+)"/i)?.[1] || "";
    const critical = criticalHref ? await readFile(path.join(outDir, "_next", criticalHref.split("/_next/")[1] || path.basename(criticalHref)), "utf8") : "";
    check("critical CSS is emitted as an asset and the full stylesheet is deferred", first.pages === 1 && criticalLink && critical.includes(".critical") && !critical.includes(".unused{") && !optimized.includes(".critical{color:red}") && optimized.includes('media="print"'));
    check("component inline styles, the noscript fallback, and the browser payload are preserved", optimized.includes(".inline{color:purple}") && optimized.includes("<noscript>") && optimized.includes("window.fixture") && optimized.includes("data-novasocial-critical-css"));
    check("the shared stylesheet is not pruned", (await readFile(cssPath, "utf8")) === css);
    const second = await inlineCriticalCss({ outDir });
    check("critical CSS finalization is idempotent", second.pages === 0 && (await readFile(indexPath, "utf8")) === optimized);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

{
  const outDir = await mkdtemp(path.join(tmpdir(), "novasocial-critical-css-base-"));
  try {
    const assetDirectory = path.join(outDir, "_next/static/chunks");
    await mkdir(assetDirectory, { recursive: true });
    await writeFile(path.join(assetDirectory, "app.css"), ".critical{color:red}");
    await writeFile(path.join(outDir, "index.html"), '<html><head><link rel="stylesheet" href="/novasocial/_next/static/chunks/app.css"></head><body><div class="critical">Hello</div></body></html>');
    const result = await inlineCriticalCss({ outDir, publicPath: "/novasocial/" });
    const optimized = await readFile(path.join(outDir, "index.html"), "utf8");
    const criticalLink = optimized.match(/<link\b[^>]*data-novasocial-critical-css[^>]*>/i)?.[0] || "";
    const criticalHref = criticalLink.match(/\bhref="([^"]+)"/i)?.[1] || "";
    const critical = criticalHref ? await readFile(path.join(outDir, "_next", criticalHref.split("/_next/")[1] || path.basename(criticalHref)), "utf8") : "";
    check("critical CSS resolves assets below a deployment base path", result.pages === 1 && criticalHref.startsWith("/novasocial/_next/") && critical.includes(".critical") && optimized.includes('media="print"'));
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

{
  const outDir = await mkdtemp(path.join(tmpdir(), "novasocial-robots-"));
  try {
    const robotsPath = path.join(outDir, "robots.txt");
    await writeFile(robotsPath, "User-agent: *\nAllow: /\nHost: https://nova.hyper.co.ke\nSitemap: https://old.example/sitemap.xml\n");
    await updateRobots(outDir);
    const robots = await readFile(robotsPath, "utf8");
    check("robots finalizer removes the unsupported Host directive", !/^Host\s*:/im.test(robots) && !robots.includes("old.example"));
    check("robots finalizer retains the canonical sitemap", robots.includes(`Sitemap: ${absoluteUrl("/sitemap.xml")}`));
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

{
  const outDir = await mkdtemp(path.join(tmpdir(), "novasocial-client-bundle-"));
  try {
    const chunks = path.join(outDir, "_next/static/chunks");
    await mkdir(chunks, { recursive: true });
    const home = "console.log('home');";
    const polyfill = "polyfill";
    const sdk = "class GoTrueClient {}";
    const motion = "createDomVisualElement";
    await writeFile(path.join(chunks, "home.js"), home);
    await writeFile(path.join(chunks, "polyfill.js"), polyfill);
    await writeFile(path.join(chunks, "sdk.js"), sdk);
    await writeFile(path.join(chunks, "motion.js"), motion);
    const statsPath = path.join(outDir, "route-stats.json");
    await writeFile(statsPath, JSON.stringify([{ route: "/", firstLoadChunkPaths: [".next/static/chunks/home.js"] }]));
    const html = (scripts) => `<!doctype html><html><body><section data-static-home-catalog>XXX videos</section>${scripts}</body></html>`;
    const homeScript = '<script src="/novasocial/_next/static/chunks/home.js" async></script>';
    const polyfillScript = '<script src="/novasocial/_next/static/chunks/polyfill.js" noModule></script>';
    const indexPath = path.join(outDir, "index.html");
    await writeFile(indexPath, html(`${homeScript}${polyfillScript}`));
    const result = await auditClientBundle({ outDir, statsPath });
    check(
      "bundle audit measures modern initial scripts and preserves the static catalog",
      result.initial.rawBytes === Buffer.byteLength(home)
        && result.initial.gzipBytes === gzipSync(home, { level: 9 }).length
        && result.polyfill.rawBytes === Buffer.byteLength(polyfill)
        && result.route.rawBytes === result.initial.rawBytes
        && result.deferredSdkChunks.includes("sdk.js")
        && result.staticHome,
    );

    await writeFile(indexPath, html(`${homeScript}<script src="/novasocial/_next/static/chunks/sdk.js" async></script>`));
    await assert.rejects(() => auditClientBundle({ outDir, statsPath }), /Supabase SDK/);
    check("bundle audit rejects an SDK chunk in the initial path", true);

    await writeFile(indexPath, html(`${homeScript}<script src="/novasocial/_next/static/chunks/motion.js" async></script>`));
    await assert.rejects(() => auditClientBundle({ outDir, statsPath }), /Motion renderer/);
    check("bundle audit rejects the full Motion renderer in the initial path", true);

    await writeFile(indexPath, html(`${homeScript}<style data-novasocial-critical-css>.critical{color:red}</style>`));
    await assert.rejects(() => auditClientBundle({ outDir, statsPath }), /Critical CSS must be externalized/);
    check("bundle audit rejects inline critical CSS in the homepage HTML", true);
  } finally {
    await rm(outDir, { recursive: true, force: true });
  }
}

console.log(`All ${passed} external pipeline checks passed.`);
