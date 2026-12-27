#!/usr/bin/env node
/**
 * Audit the JavaScript referenced by the exported homepage.
 *
 * Next's route-bundle stats use the modern-browser initial scripts (the
 * `noModule` polyfill is separate). Keep that definition here so the raw and
 * gzip numbers are reproducible without relying on hashed chunk names.
 */
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const DEFAULT_OUT_DIR = path.join(ROOT, "out");
const DEFAULT_STATS_PATH = path.join(ROOT, ".next/diagnostics/route-bundle-stats.json");
const SDK_SIGNATURES = ["GoTrueClient", "SupabaseClient", "auth/v1"];
const MOTION_RENDERER_SIGNATURES = [
  "createDomVisualElement",
  "createMotionComponentWithFeatures",
  "domAnimation",
  "domMax",
];

function gzipSize(data) {
  return gzipSync(data, { level: 9 }).length;
}

function scriptSource(tag) {
  return tag.match(/\bsrc\s*=\s*["']([^"']*)["']/i)?.[1] || "";
}

function isExternal(src) {
  return !src || /^(?:https?:)?\/\//i.test(src) || /^(?:data|blob):/i.test(src);
}

/** Resolve a root-relative or base-path-prefixed Next asset without allowing
 * a URL path to escape the export directory. */
function nextAssetFile(outDir, src) {
  if (isExternal(src)) return null;
  let pathname;
  try {
    pathname = new URL(src, "https://novasocial.invalid").pathname;
  } catch {
    return null;
  }
  const marker = "/_next/";
  const markerIndex = pathname.indexOf(marker);
  if (markerIndex < 0) return null;
  let relative;
  try {
    relative = decodeURIComponent(pathname.slice(markerIndex + marker.length));
  } catch {
    return null;
  }
  const assetRoot = path.resolve(outDir, "_next");
  const file = path.resolve(assetRoot, relative);
  return file === assetRoot || file.startsWith(`${assetRoot}${path.sep}`) ? file : null;
}

function routeAssetFile(outDir, chunkPath) {
  const normalized = chunkPath.startsWith(".next/")
    ? `/_next/${chunkPath.slice(".next/".length)}`
    : chunkPath.startsWith("static/")
      ? `/_next/${chunkPath}`
      : chunkPath;
  return nextAssetFile(outDir, normalized);
}

async function readOptionalJson(file) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch (error) {
    if (error.code === "ENOENT") return null;
    throw error;
  }
}

async function readScript(outDir, src, noModule) {
  const file = nextAssetFile(outDir, src);
  if (!file) return null;
  const data = await readFile(file);
  const source = data.toString("utf8");
  return {
    src,
    file,
    noModule,
    rawBytes: data.length,
    gzipBytes: gzipSize(data),
    hasSdk: SDK_SIGNATURES.some((signature) => source.includes(signature)),
    hasMotionRenderer: MOTION_RENDERER_SIGNATURES.some((signature) => source.includes(signature)),
  };
}

async function findDeferredSdkChunks(outDir, initialFiles) {
  const directory = path.join(outDir, "_next/static/chunks");
  let entries;
  try {
    entries = await readdir(directory, { withFileTypes: true });
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const deferred = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith(".js")) continue;
    const file = path.join(directory, entry.name);
    if (initialFiles.has(file)) continue;
    const source = await readFile(file, "utf8");
    if (SDK_SIGNATURES.some((signature) => source.includes(signature))) {
      deferred.push(entry.name);
    }
  }
  return deferred.sort();
}

/**
 * Audit `out/index.html` and, when available, Next's route-bundle stats.
 * Throws when the SDK or full Motion renderer is back in the initial path, or
 * when the static homepage catalog marker disappears.
 */
export async function auditClientBundle({
  outDir = DEFAULT_OUT_DIR,
  statsPath = DEFAULT_STATS_PATH,
} = {}) {
  const outputDirectory = path.resolve(outDir);
  const htmlPath = path.join(outputDirectory, "index.html");
  const htmlData = await readFile(htmlPath);
  const html = htmlData.toString("utf8");
  if (!html.includes("data-static-home-catalog") || !html.includes("XXX videos")) {
    throw new Error("Homepage static catalog markup is missing from the export.");
  }
  if (/<style\b[^>]*\bdata-novasocial-critical-css\b/i.test(html)) {
    throw new Error("Critical CSS must be externalized instead of inlined into the homepage HTML.");
  }

  const tags = [...html.matchAll(/<script\b[^>]*>/gi)].map((match) => match[0]);
  const scripts = (await Promise.all(tags.map((tag) => {
    const src = scriptSource(tag);
    return src && !isExternal(src)
      ? readScript(outputDirectory, src, /\bnoModule\b/i.test(tag))
      : null;
  }))).filter(Boolean);
  const initial = scripts.filter((script) => !script.noModule);
  const polyfill = scripts.filter((script) => script.noModule);
  const sum = (items, key) => items.reduce((total, item) => total + item[key], 0);
  const initialFiles = new Set(initial.map((script) => script.file));
  const initialSdk = initial.filter((script) => script.hasSdk);
  const initialMotion = initial.filter((script) => script.hasMotionRenderer);
  if (initialSdk.length) {
    throw new Error(`Supabase SDK is in the homepage initial path: ${initialSdk.map((script) => script.src).join(", ")}`);
  }
  if (initialMotion.length) {
    throw new Error(`Full Motion renderer is in the homepage initial path: ${initialMotion.map((script) => script.src).join(", ")}`);
  }

  const deferredSdkChunks = await findDeferredSdkChunks(outputDirectory, initialFiles);
  if (deferredSdkChunks.length === 0) {
    throw new Error("No deferred Supabase SDK chunk was found; the dynamic import may have been inlined.");
  }

  const stats = await readOptionalJson(statsPath);
  const homeStats = Array.isArray(stats)
    ? stats.find((entry) => entry.route === "/")
    : stats?.routes?.find?.((entry) => entry.route === "/");
  let route = null;
  if (homeStats) {
    const files = homeStats.firstLoadChunkPaths.map((chunkPath) => routeAssetFile(outputDirectory, chunkPath));
    if (files.some((file) => !file)) throw new Error("Homepage route stats contain an invalid chunk path.");
    const data = await Promise.all(files.map((file) => readFile(file)));
    route = {
      rawBytes: data.reduce((total, item) => total + item.length, 0),
      gzipBytes: data.reduce((total, item) => total + gzipSize(item), 0),
      chunks: data.length,
    };
    if (route.rawBytes !== sum(initial, "rawBytes")) {
      throw new Error(`Homepage route stats (${route.rawBytes}) do not match exported initial scripts (${sum(initial, "rawBytes")}).`);
    }
  }

  return {
    html: { rawBytes: htmlData.length, gzipBytes: gzipSize(htmlData) },
    initial: {
      rawBytes: sum(initial, "rawBytes"),
      gzipBytes: sum(initial, "gzipBytes"),
      chunks: initial.length,
      scripts: initial.map(({ src, rawBytes, gzipBytes }) => ({ src, rawBytes, gzipBytes })),
    },
    polyfill: { rawBytes: sum(polyfill, "rawBytes"), gzipBytes: sum(polyfill, "gzipBytes"), chunks: polyfill.length },
    route,
    deferredSdkChunks,
    staticHome: true,
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  auditClientBundle()
    .then((result) => {
      console.log(`Homepage initial JS: ${result.initial.rawBytes} raw / ${result.initial.gzipBytes} gzip bytes across ${result.initial.chunks} chunks.`);
      console.log(`Homepage HTML: ${result.html.rawBytes} raw / ${result.html.gzipBytes} gzip bytes; deferred Supabase chunks: ${result.deferredSdkChunks.join(", ")}.`);
    })
    .catch((error) => {
      console.error(`Client bundle audit failed: ${error.message}`);
      process.exitCode = 1;
    });
}
