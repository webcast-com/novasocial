#!/usr/bin/env node
/**
 * Build the static export without inventing routes for an empty snapshot.
 *
 * Next 16's output-export check rejects a dynamic route whose
 * generateStaticParams() returns an empty array. The manifest is allowed to
 * contain no listings, so temporarily hide only those route modules while
 * Next discovers routes. They are restored before this process exits; normal
 * online builds always render every validated record.
 */
import { spawn } from "node:child_process";
import { readFile, rename } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { cleanVideos } from "./fetch-eporner-catalog.mjs";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MANIFEST_PATH = path.join(ROOT, ".generated/eporner-seo-manifest.json");
const VIDEO_ROUTE = path.join(ROOT, "src/app/(app)/discover/external/video/[id]/page.tsx");
const CONTINUATION_ROUTE = path.join(ROOT, "src/app/(app)/discover/external/category/[slug]/page/[page]/page.tsx");
const KEYWORD_ROUTE = path.join(ROOT, "src/app/(app)/discover/external/keyword/[slug]/page.tsx");

async function readManifest() {
  try {
    return JSON.parse(await readFile(MANIFEST_PATH, "utf8"));
  } catch {
    // The normal npm prebuild writes this file. If somebody invokes the
    // wrapper directly, materialize the same offline fallback instead of
    // hiding routes while the server loader reads a populated snapshot.
    const { generateManifest } = await import("./generate-eporner-seo.mjs");
    const previousOffline = process.env.EPORNER_SITEMAP_OFFLINE;
    process.env.EPORNER_SITEMAP_OFFLINE = "1";
    try {
      return await generateManifest();
    } finally {
      if (previousOffline === undefined) delete process.env.EPORNER_SITEMAP_OFFLINE;
      else process.env.EPORNER_SITEMAP_OFFLINE = previousOffline;
    }
  }
}

/** Return the route modules that have no validated static params. */
export function emptyRouteModules(manifest) {
  const videos = cleanVideos(manifest?.videos);
  const validIds = new Set(videos.map((video) => video.id));
  const hasContinuation = (Array.isArray(manifest?.categories) ? manifest.categories : []).some((category) =>
    Array.isArray(category?.pages) && category.pages.some((page) =>
      Number(page?.page) > 1 && Array.isArray(page?.videoIds) && page.videoIds.some((id) => validIds.has(id)),
    ),
  );
  const hasKeywordPage = (Array.isArray(manifest?.keywordPages) ? manifest.keywordPages : []).some((page) =>
    Array.isArray(page?.videoIds) && page.videoIds.some((id) => validIds.has(id)),
  );
  const empty = [];
  if (!videos.length) empty.push(VIDEO_ROUTE);
  if (!hasContinuation) empty.push(CONTINUATION_ROUTE);
  if (!hasKeywordPage) empty.push(KEYWORD_ROUTE);
  return empty;
}

async function hideRoute(filePath) {
  const disabled = `${filePath}.eporner-disabled`;
  await rename(filePath, disabled);
  return () => rename(disabled, filePath);
}

export async function buildStaticExport() {
  const manifest = await readManifest();
  const restorers = [];
  try {
    for (const route of emptyRouteModules(manifest)) {
      const restore = await hideRoute(route);
      restorers.push(restore);
    }
    const nextBinary = path.join(ROOT, "node_modules/next/dist/bin/next");
    const child = spawn(process.execPath, [nextBinary, "build"], {
      cwd: ROOT,
      env: process.env,
      stdio: "inherit",
    });
    const status = await new Promise((resolve, reject) => {
      child.once("error", reject);
      child.once("close", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
    });
    if (status !== 0) process.exitCode = status;
    return status;
  } finally {
    // Restore in reverse order and make restoration failures visible without
    // masking a Next.js build error.
    for (const restore of restorers.reverse()) {
      try {
        await restore();
      } catch (error) {
        console.error(`Could not restore ${error.path || "route module"}: ${error.message}`);
        process.exitCode = 1;
      }
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  buildStaticExport().catch((error) => {
    console.error(`Static build failed: ${error.message}`);
    process.exitCode = 1;
  });
}
