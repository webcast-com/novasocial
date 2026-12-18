#!/usr/bin/env node
/**
 * Merge a permitted/curated JSON export into data/discover-videos.json.
 * This command does not contact Eporner or any other video provider.
 * Usage: node scripts/import-discover-catalog.mjs ./my-approved-videos.json
 */
import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const target = path.join(root, "data/discover-videos.json");
const inputPath = process.argv[2];

if (!inputPath) {
  console.error("Usage: node scripts/import-discover-catalog.mjs <approved-videos.json>");
  process.exit(2);
}

function validHttpsUrl(value) {
  try {
    return new URL(value).protocol === "https:";
  } catch {
    return false;
  }
}

function validate(video) {
  const issues = [];
  if (!video || typeof video !== "object") return ["record must be an object"];
  if (typeof video.slug !== "string" || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(video.slug)) issues.push("slug must be lowercase words separated by hyphens");
  if (typeof video.title !== "string" || !video.title.trim() || video.title.length > 100) issues.push("title is required (max 100 characters)");
  if (typeof video.description !== "string" || !video.description.trim() || video.description.length > 500) issues.push("description is required (max 500 characters)");
  if (!Array.isArray(video.categories) || !video.categories.length || video.categories.some((value) => typeof value !== "string" || !value.trim())) issues.push("categories must be a non-empty string array");
  if (!validHttpsUrl(video.thumbnailUrl)) issues.push("thumbnailUrl must be HTTPS");
  if (!validHttpsUrl(video.sourceUrl)) issues.push("sourceUrl must be HTTPS");
  if (video.playerUrl && !validHttpsUrl(video.playerUrl)) issues.push("playerUrl must be HTTPS");
  if (typeof video.sourceName !== "string" || !video.sourceName.trim()) issues.push("sourceName attribution is required");
  if (typeof video.publishedAt !== "string" || !Number.isFinite(Date.parse(video.publishedAt))) issues.push("publishedAt must be a valid date");
  if (video.durationSeconds !== undefined && (!Number.isInteger(video.durationSeconds) || video.durationSeconds <= 0)) issues.push("durationSeconds must be a positive integer");
  if (video.tags !== undefined && (!Array.isArray(video.tags) || video.tags.some((tag) => typeof tag !== "string" || !tag.trim()))) issues.push("tags must be an array of non-empty strings");
  return issues;
}

const source = path.resolve(process.cwd(), inputPath);
const parsed = JSON.parse(await readFile(source, "utf8"));
if (!parsed || !Array.isArray(parsed.videos)) throw new Error("Input JSON must have a top-level videos array.");
if (!parsed.videos.length) throw new Error("Input contains no videos; refusing to overwrite the catalog with an empty import.");

const incoming = parsed.videos.map((video) => ({ tags: [], ...video }));
const seen = new Set();
for (const video of incoming) {
  const issues = validate(video);
  if (seen.has(video.slug)) issues.push("slug is duplicated in this import");
  seen.add(video.slug);
  if (issues.length) throw new Error(`${video.slug ?? "(unknown record)"}: ${issues.join("; ")}`);
}

const current = JSON.parse(await readFile(target, "utf8"));
const merged = new Map(current.videos.map((video) => [video.slug, video]));
for (const video of incoming) merged.set(video.slug, video);
const output = { videos: [...merged.values()].sort((a, b) => a.title.localeCompare(b.title)) };
await writeFile(target, `${JSON.stringify(output, null, 2)}\n`);
console.log(`Imported ${incoming.length} curated record(s); catalog now contains ${output.videos.length}.`);
