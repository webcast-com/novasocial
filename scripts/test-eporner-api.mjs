/**
 * Offline wiring check for the Eporner API v2 integration.
 *
 * Verifies that the OpenAPI spec in scripts/ is present, valid, and that
 * every operation it declares is implemented by src/lib/eporner/client.ts
 * and surfaced in the /discover UI. No network calls are made, so this
 * runs anywhere (CI, sandbox) — run `npm run test:eporner`.
 *
 * Usage: node scripts/test-eporner-api.mjs [--live]
 *   --live also hits the real API (needs internet access to eporner.com).
 */
import { readFileSync, existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { buildSitemapData, buildVideoSitemap } from "./generate-eporner-video-sitemap.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const specPath = path.join(root, "scripts/eporner-api-v2.openapi.json");
const clientPath = path.join(root, "src/lib/eporner/client.ts");
const typesPath = path.join(root, "src/lib/eporner/types.ts");
const browserPath = path.join(root, "src/components/EpornerBrowser.tsx");
const pagePath = path.join(root, "src/app/(app)/discover/page.tsx");
const viewPath = path.join(root, "src/app/(app)/discover/view.tsx");
const detailPagePath = path.join(root, "src/app/(app)/discover/video/page.tsx");
const detailComponentPath = path.join(root, "src/components/EpornerVideoDetail.tsx");
const savedVideosPath = path.join(root, "src/lib/eporner/saved-videos.ts");

let failures = 0;
const check = (label, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
};

// 1. Spec file exists and parses.
check("spec file exists at scripts/eporner-api-v2.openapi.json", existsSync(specPath));
if (!existsSync(specPath)) {
  console.log("\nCannot continue without the spec file.");
  process.exit(1);
}
const spec = JSON.parse(readFileSync(specPath, "utf8"));
check("spec is OpenAPI 3.1", spec.openapi?.startsWith("3.1"), spec.openapi ?? "");
check("spec title is Eporner API", spec.info?.title === "Eporner API", spec.info?.title ?? "");
check(
  "spec server is https://www.eporner.com/api/v2",
  spec.servers?.[0]?.url === "https://www.eporner.com/api/v2",
  spec.servers?.[0]?.url ?? ""
);

// 2. Every operation in the spec is implemented in the client.
const client = readFileSync(clientPath, "utf8");
const operationToFn = {
  searchVideos: "searchVideos",
  getVideo: "getVideo",
  listRemovedVideos: "listRemovedVideos",
  getVideoStatus: "getVideoStatus",
  listCategories: "listCategories",
  listPornstars: "listPornstars",
  getOembed: "getOembed",
  getOpenapi: null, // the spec itself — no client call needed
};
for (const [route, methods] of Object.entries(spec.paths ?? {})) {
  for (const [method, operation] of Object.entries(methods)) {
    const opId = operation.operationId;
    const fn = operationToFn[opId];
    if (fn === null) {
      check(`${method.toUpperCase()} ${route} (${opId}) is the spec itself`, true);
      continue;
    }
    check(
      `${method.toUpperCase()} ${route} (${opId}) implemented as ${fn}()`,
      Boolean(fn) && client.includes(`function ${fn}`),
      fn ?? "unknown operationId"
    );
  }
}

// 3. Every schema in the spec has a matching TS type.
const types = readFileSync(typesPath, "utf8");
for (const schemaName of Object.keys(spec.components?.schemas ?? {})) {
  check(`schema ${schemaName} has a TS type`, types.includes(schemaName));
}

// 4. UI wiring: route, age gate, SEO metadata, nav.
const browser = readFileSync(browserPath, "utf8");
check("EpornerBrowser calls searchVideos()", browser.includes("searchVideos("));
check("EpornerBrowser calls listCategories()", browser.includes("listCategories("));
check("Discover video grid uses two columns on mobile", browser.includes("grid-cols-2 gap-3 sm:gap-4"));
check("EpornerBrowser ignores stale search responses", browser.includes("requestId !== requestIdRef.current"));
check("EpornerBrowser preserves results after refresh errors", browser.includes("Keep the last good results visible") && !browser.includes("setVideos([])"));
check("EpornerBrowser restores recent results from session cache", browser.includes("sessionStorage") && browser.includes("RESULTS_CACHE_MAX_AGE_MS"));
check("EpornerBrowser has an 18+ age gate", browser.includes("18+") && browser.includes("AGE_KEY"));
check("EpornerBrowser links Eporner terms", browser.includes("EPORNER_TERMS_URL"));
check("video cards link to detail pages", browser.includes("/discover/video/?id="));
check("video detail route exists", existsSync(detailPagePath));
check("video detail component loads videos by ID", existsSync(detailComponentPath) && readFileSync(detailComponentPath, "utf8").includes("getVideo(videoId"));
const detailComponent = existsSync(detailComponentPath) ? readFileSync(detailComponentPath, "utf8") : "";
check("video categories link to filtered Discover results", detailComponent.includes("/discover/?q=") && browser.includes('params.get("q")'));
check("video detail loads related videos by category", detailComponent.includes("searchVideos({") && detailComponent.includes("category.name"));
check("video detail exposes VideoObject structured data", detailComponent.includes("VideoObject") && detailComponent.includes("application/ld+json"));
check("video details load before player consent", detailComponent.includes("Fetch public video metadata") && detailComponent.includes("age-gated"));
check("video detail route is indexable", existsSync(detailPagePath) && readFileSync(detailPagePath, "utf8").includes("index: true"));
check("Discover category links are crawlable", browser.includes("href={categoryHref(category.name)}"));
check("Discover includes searchable full category picker", browser.includes("Browse categories") && browser.includes("categorySearch") && browser.includes("categories.length"));
check("category landing shows a result count and shareable URL", browser.includes("totalCount.toLocaleString()") && browser.includes("copyCategoryUrl"));
check("Load more appends and deduplicates results", browser.includes("Load more videos") && browser.includes("append || preserveCachedPages") && browser.includes("new Map([...videosRef.current, ...result.videos]"));
check("Discover return state stores category, sort, and scroll in URL/session state", browser.includes("DISCOVER_RETURN_KEY") && browser.includes("scrollY") && browser.includes("params.set(\"order\", nextOrder)"));
check("saved videos use browser localStorage with a device-storage notice", existsSync(savedVideosPath) && readFileSync(savedVideosPath, "utf8").includes("window.localStorage") && browser.includes("stored on this device only"));
check("manual Play next is offered without autoplay", detailComponent.includes("Play next") && !detailComponent.includes("setTimeout(() =>"));
check("thumbnail rendering remains age-gated", browser.includes("ageConfirmed && video.default_thumb") && detailComponent.includes("ageConfirmed && related.default_thumb"));
check("Discover page exists", existsSync(pagePath));
check("Discover view exists", existsSync(viewPath));
const page = readFileSync(pagePath, "utf8");
check("Discover page is indexable", page.includes("index: true"));
check("Discover metadata is updated for category queries", browser.includes('meta[name="description"]') && browser.includes("category} Videos"));
const navbar = readFileSync(path.join(root, "src/components/Navbar.tsx"), "utf8");
check("Navbar links to /discover", navbar.includes('"discover"'));
const robots = readFileSync(path.join(root, "src/app/robots.ts"), "utf8");
check("robots.txt allows Discover crawling", !robots.includes('disallow: "/discover/"'));
const sitemap = readFileSync(path.join(root, "src/app/sitemap.ts"), "utf8");
check("Discover is included in the sitemap", sitemap.includes('path: "discover"'));
const generatorPath = path.join(root, "scripts/generate-eporner-video-sitemap.mjs");
check("video sitemap generator exists", existsSync(generatorPath));
const videoSitemap = buildVideoSitemap({
  siteUrl: "https://nova.hyper.co.ke",
  videos: [{
    id: "AbCdEf12345",
    title: "A <title> & \"quote\"",
    embed: "https://www.eporner.com/embed/AbCdEf12345",
    url: "https://www.eporner.com/video-AbCdEf12345/example/",
    default_thumb: { src: "https://img.example/thumb.jpg?x=1&y=2" },
    keywords: "sample, catalog",
    length_sec: 95,
    categories: [{ id: 7, name: "Sample & category" }],
  }],
});
check("video sitemap includes escaped video metadata", videoSitemap.includes("A &lt;title&gt; &amp; &quot;quote&quot;") && videoSitemap.includes("Sample &amp; category"));
check("video sitemap includes a canonical detail URL", videoSitemap.includes("https://nova.hyper.co.ke/discover/video/?id=AbCdEf12345"));
const categorySitemapData = buildSitemapData({
  siteUrl: "https://nova.hyper.co.ke",
  categories: [{ name: "Sample & category" }],
  videos: [],
});
check("video sitemap build data includes category search URLs", categorySitemapData.categoryUrls[0]?.url === "https://nova.hyper.co.ke/discover/?q=Sample%20%26%20category");
const packageJson = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
check("sitemap generator runs automatically before build", packageJson.scripts.prebuild?.includes("generate-eporner-video-sitemap"));
const robotsContent = readFileSync(path.join(root, "src/app/robots.ts"), "utf8");
check("robots.txt advertises the video sitemap", robotsContent.includes("/video-sitemap.xml"));

// 5. Optional live smoke test.
if (process.argv.includes("--live")) {
  const base = "https://www.eporner.com/api/v2";
  try {
    const res = await fetch(`${base}/categories/?format=json`, { headers: { Accept: "application/json" } });
    const data = await res.json();
    check("live GET /categories/", res.ok && Array.isArray(data.categories), `status ${res.status}`);
    const search = await fetch(`${base}/video/search/?format=json&query=all&per_page=1`, {
      headers: { Accept: "application/json" },
    });
    const searchData = await search.json();
    check("live GET /video/search/", search.ok && Array.isArray(searchData.videos), `status ${search.status}`);
  } catch (error) {
    check("live Eporner API reachable", false, error.message);
  }
}

console.log(failures === 0 ? "\nAll Eporner wiring checks passed." : `\n${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
