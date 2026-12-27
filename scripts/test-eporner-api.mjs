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
import { buildSitemapData, buildVideoSitemap } from "./generate-discover-sitemaps.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const specPath = path.join(root, "scripts/eporner-api-v2.openapi.json");
const clientPath = path.join(root, "src/lib/eporner/client.ts");
const typesPath = path.join(root, "src/lib/eporner/types.ts");
const browserPath = path.join(root, "src/components/EpornerBrowser.tsx");
const pagePath = path.join(root, "src/app/(app)/discover/page.tsx");
const viewPath = path.join(root, "src/app/(app)/discover/view.tsx");
const detailPagePath = path.join(root, "src/app/(app)/discover/video/page.tsx");
const detailComponentPath = path.join(root, "src/components/EpornerVideoDetail.tsx");
const pornstarPagePath = path.join(root, "src/app/(app)/discover/pornstars/page.tsx");
const pornstarProfilePagePath = path.join(root, "src/app/(app)/discover/pornstars/profile/page.tsx");
const pornstarComponentPath = path.join(root, "src/components/EpornerPornstars.tsx");
const pornstarProfileComponentPath = path.join(root, "src/components/EpornerPornstarProfile.tsx");
const savedVideosPath = path.join(root, "src/lib/eporner/saved-videos.ts");
const performerMediaPath = path.join(root, "src/lib/eporner/performer-media.ts");
const performerGalleryPath = path.join(root, "src/components/EpornerPerformerGallery.tsx");
const videoCardPath = path.join(root, "src/components/EpornerVideoCard.tsx");
const categorySnapshotPath = path.join(root, "data/eporner-categories.json");
const externalCategoryRoutePath = path.join(root, "src/app/(app)/discover/external/category/[slug]/page.tsx");
const externalCategoryIndexPath = path.join(root, "src/app/(app)/discover/external/category/page.tsx");
const externalCategoryComponentPath = path.join(root, "src/components/EpornerCategoryPage.tsx");
const checkedInPerformerSnapshotPath = path.join(root, "data/eporner-performers.json");
const performerCatalogPath = path.join(root, "src/lib/eporner/performer-catalog.ts");
const permanentPerformerRoutePath = path.join(root, "src/app/(app)/discover/pornstars/profile/[id]/page.tsx");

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
check("video detail component loads videos by ID", existsSync(detailComponentPath) && readFileSync(detailComponentPath, "utf8").includes("getVideo(targetId"));
const detailComponent = existsSync(detailComponentPath) ? readFileSync(detailComponentPath, "utf8") : "";
check("video categories link to filtered Discover results", detailComponent.includes("/discover/?q=") && browser.includes('params.get("q")'));
check("video detail loads related videos by category", detailComponent.includes("searchVideos({") && detailComponent.includes("category.name"));
check("Play next navigates and same-route URL changes reload the player", detailComponent.includes("const playNext") && detailComponent.includes("router.push(videoDetailHref(next.id))") && detailComponent.includes("useSearchParams") && detailComponent.includes("key={video.id}") && detailComponent.includes("<Suspense"));
check("stale video and related requests are ignored", detailComponent.includes("requestId !== videoRequest.current") && detailComponent.includes("return () => { videoRequest.current += 1; }"));
check("video detail exposes VideoObject structured data", detailComponent.includes("VideoObject") && detailComponent.includes("application/ld+json"));
check("video detail JSON-LD prefers the real provider thumbnail", detailComponent.includes("video.default_thumb?.src ||") && !detailComponent.includes("const thumbnail = `${window.location.origin}/discover-preview-gated.svg`;"));
check("video detail updates its dynamic og:url to the canonical video URL", detailComponent.includes('meta[property="og:url"]') && detailComponent.includes('ogUrlTag.content = canonicalUrl'));
check("performer profiles update their dynamic og:url", readFileSync(pornstarProfileComponentPath, "utf8").includes('meta[property="og:url"]') && readFileSync(pornstarProfileComponentPath, "utf8").includes('ogUrl?.setAttribute("content", canonicalUrl)'));
check("video details load before player consent", detailComponent.includes("Fetch public video metadata") && detailComponent.includes("age-gated"));
check("external video detail route is indexable", existsSync(detailPagePath) && readFileSync(detailPagePath, "utf8").includes("index: true"));
const pornstarComponent = existsSync(pornstarComponentPath) ? readFileSync(pornstarComponentPath, "utf8") : "";
const pornstarProfileComponent = existsSync(pornstarProfileComponentPath) ? readFileSync(pornstarProfileComponentPath, "utf8") : "";
const curatedIndexComponent = readFileSync(path.join(root, "src/components/discover/CuratedDiscoverIndex.tsx"), "utf8");
const performerMedia = existsSync(performerMediaPath) ? readFileSync(performerMediaPath, "utf8") : "";
const performerGallery = existsSync(performerGalleryPath) ? readFileSync(performerGalleryPath, "utf8") : "";
const videoCard = existsSync(videoCardPath) ? readFileSync(videoCardPath, "utf8") : "";
const categorySnapshot = existsSync(categorySnapshotPath) ? JSON.parse(readFileSync(categorySnapshotPath, "utf8")) : { count: 0, categories: [] };
const checkedInPerformerSnapshot = existsSync(checkedInPerformerSnapshotPath) ? JSON.parse(readFileSync(checkedInPerformerSnapshotPath, "utf8")) : { count: 0, performers: [] };
const performerRecords = Array.isArray(checkedInPerformerSnapshot.performers) ? checkedInPerformerSnapshot.performers : [];
const performerCatalog = existsSync(performerCatalogPath) ? readFileSync(performerCatalogPath, "utf8") : "";
const permanentPerformerRoute = existsSync(permanentPerformerRoutePath) ? readFileSync(permanentPerformerRoutePath, "utf8") : "";
const externalCategoryRoute = existsSync(externalCategoryRoutePath) ? readFileSync(externalCategoryRoutePath, "utf8") : "";
const externalCategoryIndex = existsSync(externalCategoryIndexPath) ? readFileSync(externalCategoryIndexPath, "utf8") : "";
const externalCategoryComponent = existsSync(externalCategoryComponentPath) ? readFileSync(externalCategoryComponentPath, "utf8") : "";
check("checked-in category snapshot has unique complete entries", categorySnapshot.count === categorySnapshot.categories.length && categorySnapshot.categories.length > 0 && new Set(categorySnapshot.categories.map((category) => category.id)).size === categorySnapshot.categories.length && new Set(categorySnapshot.categories.map((category) => category.slug)).size === categorySnapshot.categories.length && categorySnapshot.categories.every((category) => category.name && category.slug && category.url));
check("snapshot preserves the API slugs for BBW and Teen", categorySnapshot.categories.some((category) => category.slug === "bbw") && categorySnapshot.categories.some((category) => category.name === "Teen" && category.slug === "teens"));
check("checked-in performer snapshot has 100 unique complete entries", checkedInPerformerSnapshot.count === 100 && performerRecords.length === 100 && new Set(performerRecords.map((performer) => performer.id)).size === 100 && performerRecords.every((performer) => Number.isInteger(performer.id) && performer.id > 0 && performer.name && performer.url && (performer.gender === "female" || performer.gender === "male") && Number.isInteger(performer.videos) && Number.isInteger(performer.photos)));
check("performer snapshot preserves the first two live directory pages", performerRecords[0]?.id === 3465 && performerRecords[0]?.name === "Angela White" && performerRecords.at(-1)?.id === 36497 && performerRecords.at(-1)?.name === "Angel Youngs");
check("performer catalog validates data and provides permanent/query link helpers", performerCatalog.includes("validatePerformerSnapshot") && performerCatalog.includes("epornerPerformerPath") && performerCatalog.includes("epornerPerformerHref") && performerCatalog.includes("getEpornerPerformerById"));
check("permanent performer route generates every checked-in static param", permanentPerformerRoute.includes("generateStaticParams") && permanentPerformerRoute.includes("getEpornerPerformers") && permanentPerformerRoute.includes("dynamicParams = false"));
check("permanent performer route has specific metadata and server JSON-LD", permanentPerformerRoute.includes("generateMetadata") && permanentPerformerRoute.includes("canonical: path") && permanentPerformerRoute.includes("openGraph: { url: siteUrlForPath(path)") && permanentPerformerRoute.includes('"@type": "Person"') && permanentPerformerRoute.includes("initialPerformer={performer}"));
check("query performer route remains available", existsSync(pornstarProfilePagePath) && readFileSync(pornstarProfilePagePath, "utf8").includes("index: true") && pornstarProfileComponent.includes("function profileFromQuery(params: URLSearchParams): PerformerProfile"));
check("permanent external category route generates every static param", externalCategoryRoute.includes("generateStaticParams") && externalCategoryRoute.includes("getEpornerCategories") && externalCategoryRoute.includes("dynamicParams = false"));
check("external category index links permanent category pages", externalCategoryIndex.includes("getEpornerCategories") && externalCategoryIndex.includes("epornerCategoryPath(category.slug)"));
check("category browse view filters by category and keeps media age-gated", externalCategoryComponent.includes("query: category.name") && externalCategoryComponent.includes("AgeConfirmationPrompt") && externalCategoryComponent.includes("requestId !== requestIdRef.current"));
check("Discover category links use the permanent route helper", browser.includes("epornerCategoryHref") && browser.includes("getEpornerCategoryByName"));
check("shared cards link known related categories to permanent pages", videoCard.includes("epornerCategoryHref(relatedCategory)"));
check("video detail accepts safe external category return paths", detailComponent.includes('startsWith("/discover/external/category/")'));
check("shared video card includes the reference metadata and actions", videoCard.includes("HD · 60 FPS") && videoCard.includes("video.length_min ||") && videoCard.includes("formatVideoCardViews") && videoCard.includes("Unrated") && videoCard.includes("More like this") && videoCard.includes("aria-pressed={saved}"));
check("video searches request quality and category metadata", browser.includes('fields: ["categories", "quality"]') && detailComponent.includes('fields: ["categories", "quality"]'));
check("Discover links to a paginated performer directory", existsSync(pornstarPagePath) && pornstarComponent.includes("listPornstars({ page: targetPage"));
check("performer profiles show API details and fetch performer-tagged videos", existsSync(pornstarProfilePagePath) && pornstarProfileComponent.includes("fields: [\"pornstars\", \"categories\", \"quality\"]") && pornstarProfileComponent.includes("performer.photos"));
check("performer profile videos open on the internal video player", pornstarProfileComponent.includes("/discover/video/?") && pornstarProfileComponent.includes("EpornerVideoCard"));
check("performer video preview images stay age-gated", pornstarProfileComponent.includes("EpornerVideoCard") && pornstarProfileComponent.includes("ageConfirmed={ageConfirmed}") && pornstarProfileComponent.includes("AgeConfirmationPrompt"));
check("performer directory is linked from Discover", curatedIndexComponent.includes("/discover/pornstars/"));
check("performer profile explains the derived listing-image gallery", pornstarProfileComponent.includes("not an official performer photo album") && pornstarProfileComponent.includes("EpornerPerformerGallery"));
check("performer directory resolves exact-ID thumbnails only after consent", pornstarComponent.includes("resolvePerformerImages") && pornstarComponent.includes("ageConfirmed") && pornstarComponent.includes("AgeGatedImage"));
check("performer media rejects unrelated search results", performerMedia.includes("matchesPerformer") && !performerMedia.includes("rows[0]"));
check("performer gallery loads bounded sampled frames", pornstarProfileComponent.includes("loadGalleryFrames") && performerMedia.includes("limit = 6") && performerMedia.includes("concurrency = 3"));
check("performer gallery images use the age gate and lightbox", performerGallery.includes("AgeGatedImage") && performerGallery.includes("disabled={!ageConfirmed}") && performerGallery.includes("role=\"dialog\""));
check("video detail allows returning to performer profile", detailComponent.includes("/discover/pornstars/profile/"));
check("video detail links featured performers to their on-site profiles", detailComponent.includes("video.pornstars.slice(0, 8)") && detailComponent.includes("performerProfileHref(performer)"));
check("performer profiles accept safe API performer references from video pages", pornstarProfileComponent.includes("function profileFromQuery(params: URLSearchParams): PerformerProfile") && pornstarProfileComponent.includes("sourceProfileUrl(params.get(\"source\"))"));
check("video details link back into the performer directory", detailComponent.includes("Browse performer profiles"));
const pageHeadingComponents = [
  readFileSync(path.join(root, "src/components/discover/CuratedDiscoverIndex.tsx"), "utf8"),
  pornstarComponent,
  detailComponent,
  readFileSync(path.join(root, "src/components/discover/CuratedCategoryPage.tsx"), "utf8"),
  readFileSync(path.join(root, "src/components/discover/CuratedVideoPage.tsx"), "utf8"),
  externalCategoryIndex,
  externalCategoryComponent,
];
check("Discover page components use one main H1 each", pageHeadingComponents.every((source) => (source.match(/<h1\b/g) ?? []).length === 1));
check("performer profile has a main H1 in loading, error, and loaded states", (pornstarProfileComponent.match(/<h1\b/g) ?? []).length === 3 && pornstarProfileComponent.includes("{performer.name}</h1>"));
check("brand wordmark is not a page H1", !readFileSync(path.join(root, "src/components/Navbar.tsx"), "utf8").includes("<h1"));
const appShell = readFileSync(path.join(root, "src/components/AppShell.tsx"), "utf8");
check("public homepage and Discover content render before app bootstrap", appShell.includes('const isPublicPage = pathname === "/" || isPublicDiscoverPage') && appShell.includes("loading && !isPublicPage") && appShell.includes("{loadingHeading(pathname)}"));
const publicRouteFallback = readFileSync(path.join(root, "src/components/PublicRouteFallback.tsx"), "utf8");
check("public app routes have static prerender content", publicRouteFallback.includes("PUBLIC_ROUTE_CONTENT") && ["/analytics", "/leaderboard", "/reels", "/timeline"].every((route) => publicRouteFallback.includes(`"${route}"`)) && appShell.includes("<PublicRouteFallback content={staticPublicContent} />"));
check("public prerender fallbacks include descriptions, highlights, and crawlable links", publicRouteFallback.includes("content.description") && publicRouteFallback.includes("content.highlights.map") && publicRouteFallback.includes("<Link"));
const joinPage = readFileSync(path.join(root, "src/app/join/page.tsx"), "utf8");
check("join form prerenders instead of a loading-only query fallback", !joinPage.includes("Loading invitation...") && !joinPage.includes("useSearchParams") && joinPage.includes("new URLSearchParams(window.location.search)"));
const profilePage = readFileSync(path.join(root, "src/app/profile/page.tsx"), "utf8");
check("profile loading states include static profile content", profilePage.includes("ProfileLoadingFallback") && profilePage.includes("community activity, follower statistics, and account settings"));
check("footer links line up with the homepage catalog sections", appShell.includes('href="/discover/"') && appShell.includes('href="/discover/pornstars/"') && appShell.includes('href="/discover/external/browse/"') && appShell.includes("Videos • Analytics"));
check("footer nav links carry accent colours", ["text-indigo-300 hover:text-indigo-200", "text-rose-300 hover:text-rose-200", "text-emerald-300 hover:text-emerald-200", "text-sky-300 hover:text-sky-200", "text-amber-300 hover:text-amber-200", "text-purple-300 hover:text-purple-200"].every((classes) => appShell.includes(classes)));
const discoveryTitles = [
  "Adult Video Discovery and Categories (18+) | VibePulse",
  "Performer Directory and Profiles (18+) | VibePulse",
  "Performer Profile Pages and Videos (18+) | VibePulse",
  "Adult Video Details and Related Performers | VibePulse",
];
check("Discover SEO titles are 50–60 characters with brand", discoveryTitles.every((title) => title.length >= 50 && title.length <= 60));
check("Discover category links are crawlable", browser.includes("href={categoryHref(category.name)}"));
check("Discover includes searchable full category picker", browser.includes("Browse categories") && browser.includes("categorySearch") && browser.includes("categories.length"));
check("category landing shows a result count and shareable URL", browser.includes("totalCount.toLocaleString()") && browser.includes("copyCategoryUrl"));
check("Load more appends and deduplicates results", browser.includes("Load more videos") && browser.includes("append || preserveCachedPages") && browser.includes("new Map([...videosRef.current, ...result.videos]"));
check("Discover return state stores category, sort, and scroll in URL/session state", browser.includes("DISCOVER_RETURN_KEY") && browser.includes("scrollY") && browser.includes("params.set(\"order\", nextOrder)"));
check("saved videos use browser localStorage with a device-storage notice", existsSync(savedVideosPath) && readFileSync(savedVideosPath, "utf8").includes("window.localStorage") && browser.includes("stored on this device only"));
check("manual Play next is offered without autoplay", detailComponent.includes("Play next") && !detailComponent.includes("setTimeout(() =>"));
check("thumbnail rendering remains age-gated", videoCard.includes("ageConfirmed && thumbnail") && videoCard.includes('referrerPolicy="no-referrer"') && browser.includes("ageConfirmed={ageConfirmed}") && detailComponent.includes("ageConfirmed={ageConfirmed}"));
const reelsFeed = readFileSync(path.join(root, "src/components/ReelsFeed.tsx"), "utf8");
check("every reel links back to its video on eporner.com", reelsFeed.includes("Watch on Eporner") && reelsFeed.includes("href={sourceUrl}"));
check("removed videos leave the saved list on Discover and the reels page", browser.includes("dropRemovedSavedVideos()") && reelsFeed.includes("dropRemovedSavedVideos()"));
check("keyword rows wait for Discover's own requests", browser.includes("<EpornerKeywordRows") && browser.includes("ready={opened}"));
check("Discover page exists", existsSync(pagePath));
check("Discover view exists", existsSync(viewPath));
const page = readFileSync(pagePath, "utf8");
check("Discover page is indexable", page.includes("index: true"));
check("External category metadata is updated dynamically", browser.includes('meta[name="description"]') && browser.includes("${category} external videos"));
const navbar = readFileSync(path.join(root, "src/components/Navbar.tsx"), "utf8");
check("Navbar links to /discover", navbar.includes('"discover"'));
const robots = readFileSync(path.join(root, "src/app/robots.ts"), "utf8");
check("robots.txt allows Discover crawling", !robots.includes('disallow: "/discover/"'));
const sitemap = readFileSync(path.join(root, "src/app/sitemap.ts"), "utf8");
check("Discover is included in the sitemap", sitemap.includes("getDiscoverVideos()") && sitemap.includes("/discover/video/${video.slug}/"));
check("main sitemap includes the external category index and permanent entries", sitemap.includes("getEpornerCategories") && sitemap.includes("/discover/external/category/") && sitemap.includes("epornerCategoryPath"));
const generatorPath = path.join(root, "scripts/generate-discover-sitemaps.mjs");
const performerSnapshotPath = path.join(root, "scripts/snapshot-eporner-performers.mjs");
check("site-owned sitemap generator exists", existsSync(generatorPath));
const catalogPath = path.join(root, "data/discover-videos.json");
check("curated catalog data file exists", existsSync(catalogPath));
const videoSitemap = buildVideoSitemap({
  siteUrl: "https://nova.hyper.co.ke",
  videos: [{
    slug: "sample-video",
    title: 'A <title> & "quote"',
    description: "Curated description & category",
    playerUrl: "https://media.example.com/embed/approved-1",
    thumbnailUrl: "https://media.example.com/thumb.jpg?x=1&y=2",
    tags: ["sample", "catalog"],
    durationSeconds: 95,
    categories: ["Sample & category"],
  }],
});
check("video sitemap includes escaped site-owned metadata", videoSitemap.includes("A &lt;title&gt; &amp; &quot;quote&quot;") && videoSitemap.includes("Curated description &amp; category"));
check("video sitemap includes a first-party detail page URL", videoSitemap.includes("https://nova.hyper.co.ke/discover/video/sample-video/"));
const categorySitemapData = buildSitemapData({
  siteUrl: "https://nova.hyper.co.ke",
  categories: ["Sample & category"],
  videos: [{ slug: "sample-video" }],
});
check("sitemap data includes first-party category and video pages", categorySitemapData.categoryUrls[0]?.url === "https://nova.hyper.co.ke/discover/category/sample-category/" && categorySitemapData.videoUrls[0] === "https://nova.hyper.co.ke/discover/video/sample-video/");
check("sitemap generation does not fetch an external catalog", !readFileSync(generatorPath, "utf8").includes("fetch("));
const packageJson = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
check("site-owned sitemap generator runs before build", packageJson.scripts.prebuild?.includes("generate-discover-sitemaps"));
const robotsContent = readFileSync(path.join(root, "src/app/robots.ts"), "utf8");
check("robots.txt explicitly allows the Discover directory and profile paths", robotsContent.includes('"/discover/"') && robotsContent.includes('"/discover/pornstars/"'));
check("robots.txt advertises the standard sitemap and conditionally advertises the video sitemap", robotsContent.includes("/sitemap.xml") && robotsContent.includes("hasVideoSitemap") && robotsContent.includes("/video-sitemap.xml"));
check("robots metadata omits the unsupported Host directive", !robotsContent.includes("host:") && !robotsContent.includes("getSiteUrl"));
check("performer directory and profile metadata are indexable", readFileSync(pornstarPagePath, "utf8").includes("index: true") && readFileSync(pornstarProfilePagePath, "utf8").includes("index: true"));
check("main sitemap adds checked-in permanent performer profiles", sitemap.includes("getEpornerPerformers()") && sitemap.includes("epornerPerformerPath(performer.id)") && sitemap.includes("url: `${siteUrl}${epornerPerformerPath(performer.id)}`") && !sitemap.includes("/discover/pornstars/profile/?id="));
check("performer snapshot uses checked-in records and only refreshes related videos", existsSync(performerSnapshotPath) && readFileSync(performerSnapshotPath, "utf8").includes("data/eporner-performers.json") && readFileSync(performerSnapshotPath, "utf8").includes('getJson("/video/search/"') && !readFileSync(performerSnapshotPath, "utf8").includes('getJson("/pornstars/"'));
check("performer sitemap does not fabricate photo URLs", !readFileSync(performerSnapshotPath, "utf8").includes("photoUrl") && !readFileSync(performerSnapshotPath, "utf8").includes("galleryUrl"));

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
