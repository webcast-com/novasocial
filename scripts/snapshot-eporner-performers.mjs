#!/usr/bin/env node
/** Build optional related-video metadata from the checked-in performer snapshot. */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API_BASE = (process.env.NEXT_PUBLIC_EPORNER_API_BASE ?? "https://www.eporner.com/api/v2").replace(/\/$/, "");
const PERFORMERS_TO_SEARCH = 32;
const VIDEOS_PER_PERFORMER = 6;
const CONCURRENCY = 4;
const TIMEOUT_MS = 8000;

async function getJson(endpoint, params) {
  const url = new URL(`${API_BASE}${endpoint}`);
  url.searchParams.set("format", "json");
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, String(value));
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal, headers: { Accept: "application/json" } });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return await response.json();
  } finally {
    clearTimeout(timeout);
  }
}

async function mapLimit(values, limit, mapper) {
  const output = new Array(values.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(limit, values.length) }, async () => {
    while (cursor < values.length) {
      const index = cursor++;
      try {
        output[index] = await mapper(values[index]);
      } catch (error) {
        console.warn(`Skipping performer video snapshot: ${error.message}`);
        output[index] = [];
      }
    }
  }));
  return output;
}

async function main() {
  const checkedInPath = path.join(ROOT, "data/eporner-performers.json");
  const checkedIn = JSON.parse(await readFile(checkedInPath, "utf8"));
  if (!checkedIn || !Array.isArray(checkedIn.performers) || checkedIn.count !== checkedIn.performers.length) {
    throw new Error("data/eporner-performers.json must contain a complete performers array and matching count.");
  }
  const performers = checkedIn.performers.filter((person) =>
    Number.isInteger(person.id) && person.id > 0 && person.name && person.url
  );
  if (performers.length !== checkedIn.performers.length) {
    throw new Error("data/eporner-performers.json contains an incomplete performer record.");
  }

  // The checked-in records are the source for profile pages and sitemap URLs.
  // Related-video refreshes are opt-in so a normal build never needs the API.
  const snapshot = { generatedAt: new Date().toISOString(), performers, videos: [] };
  const refreshRelatedVideos = process.env.EPORNER_SITEMAP_ONLINE === "1" && process.env.EPORNER_SITEMAP_OFFLINE !== "1";
  if (refreshRelatedVideos) {
    const videoLists = await mapLimit(performers.slice(0, PERFORMERS_TO_SEARCH), CONCURRENCY, async (person) => {
      const data = await getJson("/video/search/", {
        query: person.name,
        page: 1,
        per_page: VIDEOS_PER_PERFORMER,
        order: "most-popular",
        thumbsize: "medium",
        thumbs: "default",
        fields: "pornstars",
      });
      if (!Array.isArray(data.videos)) return [];
      return data.videos.filter((video) => video.id && video.title && video.embed && video.pornstars?.some((ref) => ref.id === person.id));
    });
    const videoById = new Map();
    for (const list of videoLists) for (const video of list) videoById.set(video.id, video);
    snapshot.videos = [...videoById.values()];
  }

  const generatedDir = path.join(ROOT, ".generated");
  await mkdir(generatedDir, { recursive: true });
  await writeFile(path.join(generatedDir, "eporner-performer-snapshot.json"), `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`Loaded ${snapshot.performers.length} checked-in performers and snapshotted ${snapshot.videos.length} related videos for discovery.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
