// Tests for the VibeReels stock clip library (src/lib/stock/videos.ts).
//
// Everything here runs offline: the provider mapping is pure, and the search
// client is exercised against a stubbed `fetch`, so the suite needs no API keys
// and makes no network calls.
//
// Usage: npm run test:stock      (or: node scripts/test-stock-videos.mjs)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const MODULE_URL = new URL("../src/lib/stock/videos.ts", import.meta.url).href;

// This module imports TypeScript source directly, which needs Node's type
// stripping. Re-exec once with the flag on Node versions where it is opt-in.
if (!process.features?.typescript) {
  try {
    execFileSync(
      process.execPath,
      ["--experimental-strip-types", "--no-warnings", fileURLToPath(import.meta.url), ...process.argv.slice(2)],
      { stdio: "inherit" }
    );
    process.exit(0);
  } catch (error) {
    console.error("These tests need Node 22.6+ (TypeScript type stripping).");
    process.exit(error.status ?? 1);
  }
}

// Keys must be present before the module is evaluated: it reads them once at
// import time, exactly like the build does.
process.env.NEXT_PUBLIC_PEXELS_API_KEY = "test-pexels-key";
process.env.NEXT_PUBLIC_PIXABAY_API_KEY = "test-pixabay-key";

const {
  mapPexelsVideo,
  mapPixabayVideo,
  pickPexelsFile,
  pickPixabayFile,
  pickBestFile,
  stockTitleFromTags,
  stockPostContent,
  formatClipDuration,
  stockProviders,
  hasStockProvider,
  defaultStockProvider,
  searchStockVideos,
  StockVideoError,
} = await import(MODULE_URL);

let passed = 0;
const check = async (name, fn) => {
  await fn();
  passed += 1;
  console.log("  \u2713", name);
};

// ---------------------------------------------------------------------------
// Fixtures shaped like the live payloads
// ---------------------------------------------------------------------------

const pexelsPayload = {
  page: 1,
  per_page: 12,
  total_results: 1000,
  next_page: "https://api.pexels.com/videos/search?page=2",
  videos: [
    {
      id: 10,
      url: "https://www.pexels.com/video/10/",
      image: "https://images.pexels.com/videos/10/pictures/preview-0.jpg",
      duration: 30,
      tags: ["ocean", "blue", "waves", "4k"],
      user: { id: 1, name: "Ada", url: "https://www.pexels.com/@ada" },
      video_files: [
        { link: "https://cdn/10-4k.mp4", width: 2160, height: 3840, file_type: "video/mp4" },
        { link: "https://cdn/10-hd.mp4", width: 1080, height: 1920, file_type: "video/mp4" },
        { link: "https://cdn/10-hls.m3u8", width: 1080, height: 1920, file_type: "application/x-mpegURL" },
      ],
    },
    // No playable file → must be dropped, not rendered as a black tile.
    { id: 11, tags: [], video_files: [] },
  ],
};

const pixabayPayload = {
  totalHits: 250,
  hits: [
    {
      id: 20,
      pageURL: "https://pixabay.com/videos/id-20/",
      tags: "city, lights, night",
      duration: 14,
      user: "Motion Guy",
      user_id: 5,
      videos: {
        small: { url: "https://cdn/20-small.mp4", width: 540, height: 960 },
        medium: { url: "https://cdn/20.mp4", width: 1080, height: 1920 },
      },
    },
  ],
};

// Stubbed network — records every call so caching can be asserted.
const calls = [];
let respond = () => ({ status: 200, body: pexelsPayload });
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  const { status, body } = respond(String(url));
  return { ok: status >= 200 && status < 300, status, json: async () => body };
};

// ---------------------------------------------------------------------------

console.log("Configuration");
await check("both keys configured are detected, Pexels first", () => {
  assert.deepEqual(stockProviders(), ["pexels", "pixabay"]);
  assert.equal(hasStockProvider(), true);
  assert.equal(defaultStockProvider(), "pexels");
});

await check("a build with no keys (or blank variables) has no provider", () => {
  // Runs in a child process so the module is evaluated with a clean environment.
  const script = `const m = await import(${JSON.stringify(MODULE_URL)}); console.log(JSON.stringify(m.stockProviders()));`;
  const output = execFileSync(
    process.execPath,
    ["--experimental-strip-types", "--no-warnings", "--input-type=module", "-e", script],
    {
      encoding: "utf8",
      env: { ...process.env, NEXT_PUBLIC_PEXELS_API_KEY: "", NEXT_PUBLIC_PIXABAY_API_KEY: "   " },
    }
  );
  assert.equal(output.trim(), "[]");
});

console.log("File selection");
await check("prefers a portrait rendition at >=720px over a 4K master", () => {
  const file = pickPexelsFile(pexelsPayload.videos[0].video_files, "portrait");
  assert.equal(file.url, "https://cdn/10-hd.mp4");
  assert.equal(file.width, 1080);
});

await check("ignores HLS/stream files that <video src> cannot play", () => {
  const file = pickBestFile([
    { url: "https://cdn/hls.m3u8", width: 1080, height: 1920 },
    { url: "https://cdn/ok.mp4", width: 720, height: 1280 },
  ]);
  assert.equal(file.url, "https://cdn/ok.mp4");
});

await check("falls back to the largest file when no orientation matches", () => {
  const file = pickPexelsFile(
    [
      { link: "https://cdn/a.mp4", width: 640, height: 360, file_type: "video/mp4" },
      { link: "https://cdn/b.mp4", width: 1920, height: 1080, file_type: "video/mp4" },
      { link: "https://cdn/c.mp4", width: 1280, height: 720, file_type: "video/mp4" },
    ],
    "portrait"
  );
  assert.equal(file.url, "https://cdn/c.mp4");
});

await check("rejects malformed file lists", () => {
  assert.equal(pickPexelsFile([], "portrait"), null);
  assert.equal(pickPexelsFile(undefined), null);
  assert.equal(pickPexelsFile([{ link: "", width: 0, height: 0 }]), null);
  assert.equal(pickPexelsFile("nope"), null);
  assert.equal(pickPixabayFile(null), null);
});

await check("Pixabay sizes are read and oriented correctly", () => {
  const portrait = pickPixabayFile(pixabayPayload.hits[0].videos, "portrait");
  assert.equal(portrait.url, "https://cdn/20.mp4");
  const landscape = pickPixabayFile(
    { large: { url: "https://cdn/l.mp4", width: 1920, height: 1080 } },
    "landscape"
  );
  assert.equal(landscape.url, "https://cdn/l.mp4");
});

console.log("Mapping");
await check("maps a Pexels video into a StockVideo", () => {
  const video = mapPexelsVideo(pexelsPayload.videos[0], "portrait");
  assert.equal(video.id, "pexels:10");
  assert.equal(video.provider, "pexels");
  assert.equal(video.title, "Ocean, blue, waves");
  assert.equal(video.creditName, "Ada");
  assert.equal(video.creditUrl, "https://www.pexels.com/@ada");
  assert.equal(video.pageUrl, "https://www.pexels.com/video/10/");
  assert.equal(video.posterUrl.includes("pictures/preview-0.jpg"), true);
  assert.equal(video.durationSeconds, 30);
});

await check("drops Pexels entries without an id or a file", () => {
  assert.equal(mapPexelsVideo({ id: 1, video_files: [] }), null);
  assert.equal(mapPexelsVideo({ video_files: pexelsPayload.videos[0].video_files }), null);
  assert.equal(mapPexelsVideo(null), null);
});

await check("maps a Pixabay hit including its creator profile", () => {
  const video = mapPixabayVideo(pixabayPayload.hits[0], "portrait");
  assert.equal(video.id, "pixabay:20");
  assert.equal(video.providerLabel, "Pixabay");
  assert.equal(video.title, "City, lights, night");
  assert.equal(video.creditUrl, "https://pixabay.com/users/motion-guy-5/");
  assert.equal(video.pageUrl, "https://pixabay.com/videos/id-20/");
  assert.equal(video.posterUrl, null);
});

console.log("Titles & formatting");
await check("derives a title from tags with sane limits", () => {
  assert.equal(stockTitleFromTags(["a", "b", "c", "d"]), "A, b, c");
  assert.equal(stockTitleFromTags("x, y"), "X, y");
  assert.equal(stockTitleFromTags([]), "Stock video clip");
  assert.equal(stockTitleFromTags(null), "Stock video clip");
  assert.equal(stockTitleFromTags(["a".repeat(40)]), "Stock video clip");
  assert.equal(stockTitleFromTags(["z".repeat(90) + "zz"]).length <= 90, true);
});

await check("formats clip durations", () => {
  assert.equal(formatClipDuration(83), "1:23");
  assert.equal(formatClipDuration(5), "0:05");
  assert.equal(formatClipDuration(null), "");
  assert.equal(formatClipDuration(0), "");
});

console.log("Post body");
await check("writes the attribution line, with and without a caption", () => {
  const video = mapPexelsVideo(pexelsPayload.videos[0], "portrait");
  assert.equal(
    stockPostContent(video, ""),
    "\u{1F3AC} Stock clip: Ada via Pexels \u2014 https://www.pexels.com/video/10/"
  );
  const withCaption = stockPostContent(video, "  Watch the tide  ");
  assert.equal(withCaption.split("\n\n")[0], "Watch the tide");
  assert.equal(withCaption.includes("via Pexels"), true);
  assert.equal(stockPostContent(video, "x".repeat(900)).length < 1000, true);
});

console.log("Pexels search");
await check("sends the key, query, paging, orientation and size", () => {
  calls.length = 0;
  respond = () => ({ status: 200, body: pexelsPayload });
  return searchStockVideos({ provider: "pexels", query: "ocean", orientation: "portrait", page: 1, perPage: 12 }).then((result) => {
    const url = new URL(calls[0].url);
    assert.equal(url.pathname, "/videos/search");
    assert.equal(url.searchParams.get("query"), "ocean");
    assert.equal(url.searchParams.get("orientation"), "portrait");
    assert.equal(url.searchParams.get("per_page"), "12");
    assert.equal(url.searchParams.get("page"), "1");
    assert.equal(calls[0].init.headers.Authorization, "test-pexels-key");
    assert.equal(result.videos.length, 1, "unplayable clip dropped");
    assert.equal(result.videos[0].videoUrl, "https://cdn/10-hd.mp4");
    assert.equal(result.hasMore, true);
    assert.equal(result.totalResults, 1000);
  });
});

await check("repeats are served from the 30-minute cache", async () => {
  calls.length = 0;
  const result = await searchStockVideos({ provider: "pexels", query: "ocean", orientation: "portrait", page: 1, perPage: 12 });
  assert.equal(calls.length, 0, "no second request");
  assert.equal(result.videos[0].id, "pexels:10");
});

await check("an empty query browses Pexels popular instead of search", async () => {
  calls.length = 0;
  respond = () => ({ status: 200, body: { ...pexelsPayload, next_page: undefined } });
  const result = await searchStockVideos({ provider: "pexels", query: "", orientation: "landscape" });
  assert.equal(new URL(calls[0].url).pathname, "/videos/popular");
  assert.equal(result.hasMore, false);
});

console.log("Pixabay search");
await check("carries key, q, safesearch and paging", async () => {
  calls.length = 0;
  respond = () => ({ status: 200, body: pixabayPayload });
  const result = await searchStockVideos({ provider: "pixabay", query: "city", page: 1, perPage: 12 });
  const url = new URL(calls[0].url);
  assert.equal(url.searchParams.get("key"), "test-pixabay-key");
  assert.equal(url.searchParams.get("q"), "city");
  assert.equal(url.searchParams.get("safesearch"), "true");
  assert.equal(result.videos[0].id, "pixabay:20");
  assert.equal(result.hasMore, true, "250 hits > one page of 12");
});

await check("an empty query explains itself instead of calling the API", async () => {
  calls.length = 0;
  await assert.rejects(
    () => searchStockVideos({ provider: "pixabay", query: "   " }),
    (error) => error instanceof StockVideoError && /Type a search term/.test(error.message)
  );
  assert.equal(calls.length, 0);
});

console.log("Failure handling");
await check("a rejected key produces a member-safe message", async () => {
  respond = () => ({ status: 401, body: {} });
  await assert.rejects(
    () => searchStockVideos({ provider: "pexels", query: "rejected key" }),
    (error) => error instanceof StockVideoError && error.status === 401 && /API key was rejected/.test(error.message)
  );
});

await check("rate limits are surfaced, and failures are never cached", async () => {
  respond = () => ({ status: 429, body: {} });
  const limited = await searchStockVideos({ provider: "pexels", query: "rate" }).catch((error) => error);
  assert.equal(limited.status, 429);
  assert.match(limited.message, /limit reached/);

  calls.length = 0;
  respond = () => ({ status: 200, body: pexelsPayload });
  const retry = await searchStockVideos({ provider: "pexels", query: "rate" });
  assert.equal(calls.length, 1, "retry goes back to the network");
  assert.equal(retry.videos.length, 1);
});

await check("network failures do not leak internals", async () => {
  globalThis.fetch = async () => {
    throw new TypeError("Failed to fetch");
  };
  const error = await searchStockVideos({ provider: "pexels", query: "offline" }).catch((caught) => caught);
  assert.ok(error instanceof StockVideoError);
  assert.match(error.message, /Could not reach the stock video service/);
});

await check("an aborted search resolves as a cancellation, not a result", async () => {
  globalThis.fetch = (url, init = {}) =>
    new Promise((_, reject) => {
      init.signal?.addEventListener("abort", () => {
        const abort = new Error("Aborted");
        abort.name = "AbortError";
        reject(abort);
      });
    });
  const controller = new AbortController();
  const pending = searchStockVideos({ provider: "pexels", query: "cancel me", signal: controller.signal });
  controller.abort();
  await assert.rejects(pending, (error) => error instanceof StockVideoError && /cancelled/.test(error.message));
});

console.log(`\n${passed} checks passed`);
