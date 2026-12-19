import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import ts from "typescript";

// The helper has type-only imports, so transpiling it in memory lets this
// offline test run on the same Node versions as the rest of the project.
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const mediaPath = path.join(root, "src/lib/eporner/performer-media.ts");
const source = readFileSync(mediaPath, "utf8");
const output = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const loaded = { exports: {} };
const evaluate = vm.runInThisContext(`(function (exports, module, require) {${output}\n})`, { filename: mediaPath });
evaluate(loaded.exports, loaded, createRequire(import.meta.url));
const {
  buildPerformerGallery,
  imageUrl,
  loadGalleryFrames,
  matchesPerformer,
  resetPerformerMediaCaches,
  resolvePerformerImage,
  resolvePerformerImages,
} = loaded.exports;

const makeVideo = (id, performerId, src, title = id) => ({
  id,
  title,
  default_thumb: { src, width: 640, height: 360, size: "medium" },
  pornstars: [{ id: performerId, name: `Performer ${performerId}`, url: "https://eporner.com/pornstar/example/" }],
});

assert.equal(imageUrl("https://cdn.example.test/a.jpg"), "https://cdn.example.test/a.jpg");
assert.equal(imageUrl("javascript:alert(1)"), "");
assert.equal(imageUrl("/relative.jpg"), "");
assert.equal(imageUrl("http://cdn.example.test/a.jpg"), "");
assert.equal(matchesPerformer(makeVideo("aaaaaaaaaaa", 7, "https://cdn.example.test/a.jpg"), 7), true);
assert.equal(matchesPerformer(makeVideo("aaaaaaaaaaa", 8, "https://cdn.example.test/a.jpg"), 7), false);

resetPerformerMediaCaches();
let searches = 0;
const search = async () => {
  searches += 1;
  return { videos: [
    makeVideo("bbbbbbbbbbb", 8, "https://cdn.example.test/wrong.jpg"),
    makeVideo("aaaaaaaaaaa", 7, "https://cdn.example.test/right.jpg"),
  ] };
};
assert.equal(await resolvePerformerImage({ id: 7, name: "Exact Performer" }, search), "https://cdn.example.test/right.jpg");
assert.equal(await resolvePerformerImage({ id: 7, name: "Exact Performer" }, search), "https://cdn.example.test/right.jpg");
assert.equal(searches, 1, "resolved images should be cached");

resetPerformerMediaCaches();
let missSearches = 0;
const missSearch = async () => {
  missSearches += 1;
  return { videos: [makeVideo("bbbbbbbbbbb", 8, "https://cdn.example.test/wrong.jpg")] };
};
assert.equal(await resolvePerformerImage({ id: 7, name: "Exact Performer" }, missSearch), "");
assert.equal(await resolvePerformerImage({ id: 7, name: "Exact Performer" }, missSearch), "");
assert.equal(missSearches, 1, "misses should be cached briefly");

resetPerformerMediaCaches();
const matched = makeVideo("aaaaaaaaaaa", 7, "https://cdn.example.test/one.jpg", "Matched listing");
matched.thumbs = [{ src: "https://cdn.example.test/frame.jpg", width: 640 }];
const unrelated = makeVideo("bbbbbbbbbbb", 8, "https://cdn.example.test/unrelated.jpg");
const gallery = buildPerformerGallery([matched, unrelated], [
  { src: "https://cdn.example.test/fetched.jpg", videoId: matched.id, title: matched.title },
], { performerId: 7 });
assert.equal(gallery[0].kind, "cover");
assert.equal(gallery.some((item) => item.src.includes("unrelated")), false);
assert.equal(new Set(gallery.map((item) => item.src)).size, gallery.length);
assert.equal(gallery.some((item) => item.src.includes("fetched")), true);

resetPerformerMediaCaches();
let detailCalls = 0;
let detailParams;
const details = await loadGalleryFrames([matched, unrelated], async (id, params) => {
  detailCalls += 1;
  detailParams = params;
  return {
    ...makeVideo(id, id === matched.id ? 7 : 8, "https://cdn.example.test/detail.jpg"),
    thumbs: [{ src: `https://cdn.example.test/${id}.jpg`, width: 640 }],
  };
}, { performerId: 7, limit: 1, concurrency: 1 });
assert.equal(detailCalls, 1);
assert.equal(detailParams?.thumbs, "all", "sampled frames require the API's all-thumbs response");
assert.equal(details.length, 1);
assert.equal(details[0].videoId, matched.id);

resetPerformerMediaCaches();
const wrongPerformerFrames = await loadGalleryFrames([matched], async () => ({
  ...matched,
  pornstars: [{ id: 999, name: "Someone else", url: "https://eporner.com/pornstar/other/" }],
}), { performerId: 7 });
assert.deepEqual(wrongPerformerFrames, [], "detail responses must also match the performer ID");

resetPerformerMediaCaches();
const people = Array.from({ length: 6 }, (_, index) => ({ id: index + 1, name: `Performer ${index + 1}` }));
let active = 0;
let maxActive = 0;
let calls = 0;
const resolved = await resolvePerformerImages(people, async () => {
  calls += 1;
  active += 1;
  maxActive = Math.max(maxActive, active);
  await new Promise((resolve) => setTimeout(resolve, 10));
  active -= 1;
  return { videos: [] };
}, { limit: people.length, concurrency: 2 });
assert.equal(calls, people.length);
assert.equal(maxActive, 2, "directory searches should have bounded concurrency");
assert.equal(resolved.size, 0);

console.log("All performer media behavioral checks passed.");
