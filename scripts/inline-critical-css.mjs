#!/usr/bin/env node
/**
 * Extract the CSS used by each prerendered document and defer the remaining
 * stylesheet. The critical rules are written to a hashed stylesheet beside the
 * source CSS instead of being inlined into the HTML: inlining the whole Tailwind
 * theme into every document makes the HTML payload larger than the baseline.
 *
 * The file name is retained for compatibility with the existing finalizer and
 * tests. Next's experimental.inlineCss is deliberately not used because it
 * inlines the entire global bundle (and its RSC payload).
 */
import Beasties from "beasties";
import { createHash } from "node:crypto";
import { readFile, readdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_OUT_DIR = path.join(ROOT, "out");
const MARKER = "data-novasocial-critical-css";
const CONTAINER = "data-beasties-container";

function normalizePublicPath(value) {
  if (!value) return "/";
  const withLeadingSlash = String(value).startsWith("/") ? String(value) : `/${value}`;
  return withLeadingSlash.endsWith("/") ? withLeadingSlash : `${withLeadingSlash}/`;
}

async function collectHtmlFiles(directory) {
  const files = [];
  const entries = await readdir(directory, { withFileTypes: true });
  for (const entry of entries) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectHtmlFiles(entryPath));
    else if (entry.isFile() && entry.name.endsWith(".html")) files.push(entryPath);
  }
  return files.sort();
}

function withoutNoscript(html) {
  return html.replace(/<noscript\b[^>]*>[\s\S]*?<\/noscript>/gi, "");
}

function stylesheetTags(html) {
  return [...withoutNoscript(html).matchAll(/<link\b[^>]*>/gi)]
    .map((match) => match[0])
    .filter((tag) => /\brel\s*=\s*["'][^"']*\bstylesheet\b/i.test(tag));
}

function isDeferredStylesheet(tag) {
  return /\bmedia\s*=\s*["']print["']/i.test(tag)
    || (/\brel\s*=\s*["'][^"']*\bpreload\b/i.test(tag) && /\bas\s*=\s*["']style["']/i.test(tag));
}

function isLocalStylesheet(tag) {
  if (/\bdata-beasties-skip\b/i.test(tag)) return false;
  const href = tag.match(/\bhref\s*=\s*["']([^"']*)["']/i)?.[1] || "";
  return href.length > 0 && !/^(?:https?:)?\/\//i.test(href);
}

function hrefFromTag(tag) {
  return tag.match(/\bhref\s*=\s*["']([^"']*)["']/i)?.[1] || "";
}

/** Resolve a Next asset without allowing a URL path to escape the export. */
function assetFileForHref(outDir, href) {
  if (!href || /^(?:https?:)?\/\//i.test(href) || /^(?:data|blob):/i.test(href)) return null;
  let pathname;
  try {
    pathname = new URL(href, "https://novasocial.invalid").pathname;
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
  return file.startsWith(`${assetRoot}${path.sep}`) ? file : null;
}

function firstLocalStylesheet(html, outDir) {
  for (const tag of stylesheetTags(html)) {
    if (!isLocalStylesheet(tag)) continue;
    const href = hrefFromTag(tag);
    const file = assetFileForHref(outDir, href);
    if (file) return { href, file };
  }
  return null;
}

function styleContents(tag) {
  return tag.replace(/^<style\b[^>]*>/i, "").replace(/<\/style>$/i, "");
}

function escapeAttribute(value) {
  return value.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
}

function criticalHref(sourceHref, filename) {
  // Keep the source asset's directory and any deployment base path. Query
  // strings are deliberately omitted from the new content-hashed URL.
  const clean = sourceHref.split(/[?#]/, 1)[0];
  const slash = clean.lastIndexOf("/");
  return `${slash >= 0 ? clean.slice(0, slash + 1) : ""}${filename}`;
}

function removeGeneratedContainer(html, original) {
  if (new RegExp(`<html\\b[^>]*\\b${CONTAINER}\\b`, "i").test(original)) return html;
  return html.replace(/<html\b[^>]*>/i, (tag) => tag.replace(new RegExp(`\\s+${CONTAINER}(?:=(?:"[^"]*"|'[^']*'|[^\\s>]+))?`, "i"), ""));
}

function generatedStyles(html, nonce) {
  const noncePattern = new RegExp(`\\bnonce\\s*=\\s*["']${nonce}["']`, "i");
  return [...html.matchAll(/<style\b[^>]*>[\s\S]*?<\/style>/gi)]
    .map((match) => match[0])
    .filter((tag) => noncePattern.test(tag.slice(0, tag.indexOf(">") + 1)));
}

/**
 * Optimize every exported HTML document that references a local stylesheet.
 * Beasties evaluates the complete prerendered DOM, then its generated style is
 * moved to a content-addressed asset. A marker makes repeated finalization runs
 * safe; an absent export is a no-op for callers that use this script independently
 * of the static build.
 */
export async function inlineCriticalCss({ outDir = DEFAULT_OUT_DIR, publicPath = process.env.NEXT_PUBLIC_BASE_PATH } = {}) {
  const outputDirectory = path.resolve(outDir);
  let files;
  try {
    files = await collectHtmlFiles(outputDirectory);
  } catch (error) {
    if (error.code === "ENOENT") return { pages: 0, skipped: 0 };
    throw error;
  }

  const options = {
    path: outputDirectory,
    publicPath: normalizePublicPath(publicPath),
    preload: "media",
    noscriptFallback: true,
    // Preserve any styles already written by components. Only styles created
    // from external stylesheets should be reduced to critical rules.
    reduceInlineStyles: false,
    // Do not prune the shared asset: other routes and RSC navigation still
    // need the complete stylesheet.
    pruneSource: false,
    logLevel: "warn",
  };

  let pages = 0;
  let skipped = 0;
  for (const file of files) {
    const original = await readFile(file, "utf8");
    if (original.includes(MARKER) || stylesheetTags(original).length === 0) {
      skipped += 1;
      continue;
    }

    const source = firstLocalStylesheet(original, outputDirectory);
    if (!source) {
      skipped += 1;
      continue;
    }

    // Beasties applies this temporary nonce to styles created from external
    // sheets. It lets us distinguish those from component-owned inline styles;
    // the generated style is removed when its asset is written.
    const nonce = `novasocial-critical-${createHash("sha256").update(original).digest("hex").slice(0, 16)}`;
    const markedProcessor = new Beasties({
      ...options,
      nonce,
    });
    const processed = await markedProcessor.process(original);
    const generated = generatedStyles(processed, nonce);
    if (generated.length === 0) {
      skipped += 1;
      continue;
    }

    const remainingBlocking = stylesheetTags(processed).filter((tag) => isLocalStylesheet(tag) && !isDeferredStylesheet(tag));
    if (remainingBlocking.length > 0) {
      throw new Error(`Critical CSS could not defer ${remainingBlocking[0]} in ${path.relative(outputDirectory, file)}`);
    }

    const critical = generated.map(styleContents).join("\n");
    if (!critical.trim()) {
      skipped += 1;
      continue;
    }
    const hash = createHash("sha256").update(critical).digest("hex").slice(0, 16);
    const filename = `critical-${hash}.css`;
    const criticalFile = path.join(path.dirname(source.file), filename);
    await writeFile(criticalFile, critical);

    const link = `<link rel="stylesheet" href="${escapeAttribute(criticalHref(source.href, filename))}" ${MARKER}>`;
    let optimized = processed;
    generated.forEach((tag, index) => {
      optimized = optimized.replace(tag, index === 0 ? link : "");
    });
    optimized = removeGeneratedContainer(optimized, original);

    if (optimized === original) {
      skipped += 1;
      continue;
    }
    await writeFile(file, optimized);
    pages += 1;
  }
  return { pages, skipped };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  inlineCriticalCss().then(({ pages, skipped }) => {
    console.log(`Critical CSS: externalized ${pages} page(s); skipped ${skipped}.`);
  }).catch((error) => {
    console.error(`Critical CSS optimization failed: ${error.message}`);
    process.exitCode = 1;
  });
}
