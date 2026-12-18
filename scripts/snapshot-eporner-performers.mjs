#!/usr/bin/env node
/** Build a bounded performer/video discovery snapshot for static sitemap output. */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API_BASE = (process.env.NEXT_PUBLIC_EPORNER_API_BASE ?? "https://www.eporner.com/api/v2").replace(/\/$/, "");
const PERFORMER_LIMIT = 1000;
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
  const generatedDir = path.join(ROOT, ".generated");
  await mkdir(generatedDir, { recursive: true });
  const snapshot = { generatedAt: new Date().toISOString(), performers: [], videos: [] };

  if (process.env.EPORNER_SITEMAP_OFFLINE !== "1") {
    try {
      const response = await getJson("/pornstars/", { page: 1, per_page: PERFORMER_LIMIT });
      if (!Array.isArray(response.pornstars)) throw new Error("Pornstar list response did not contain a performers array.");
      snapshot.performers = response.pornstars.filter((person) => Number.isInteger(person.id) && person.name && person.url);
      snapshot.totalPerformerCount = Number(response.total_count) || snapshot.performers.length;

      const videoLists = await mapLimit(snapshot.performers.slice(0, PERFORMERS_TO_SEARCH), CONCURRENCY, async (person) => {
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
    } catch (error) {
      console.warn(`Eporner performer sitemap snapshot unavailable; continuing without external performer entries: ${error.message}`);
      snapshot.performers = [];
      snapshot.videos = [];
    }
  }

  await writeFile(path.join(generatedDir, "eporner-performer-snapshot.json"), `${JSON.stringify(snapshot, null, 2)}\n`);
  console.log(`Snapshotted ${snapshot.performers.length} performers and ${snapshot.videos.length} related videos for discovery.`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
