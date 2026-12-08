// Next.js configuration used ONLY by the GitHub Pages workflow.
//
// GitHub Pages serves static files, so `.github/workflows/nextjs.yml` copies
// this file over `next.config.ts` before running `next build`. The regular
// `next.config.ts` stays untouched for the Vercel deployment (the app needs a
// Node server there — route handlers, sessions, PostgreSQL).
//
// `basePath` is detected from `GITHUB_REPOSITORY` so the same file works for
// both URLs GitHub Pages serves:
//   * https://webcast-com.github.io/novasocial  → basePath "/novasocial"
//   * https://nova.hyper.co.ke                  → no basePath (custom domains
//     are served from the root, for the repo and for any other proxy)
import type { NextConfig } from "next";

const repo = (process.env.GITHUB_REPOSITORY ?? "").toLowerCase();
const isProjectPage = repo === "webcast-com/novasocial";
const basePath = isProjectPage ? "/novasocial" : "";

const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  basePath,
  assetPrefix: basePath ? `${basePath}/` : undefined,
  env: { NEXT_PUBLIC_BASE_PATH: basePath },
  // Keep the sandbox preview proxy working when this config is used locally.
  allowedDevOrigins: ["*.e2b.app", "localhost:3000"],
};

export default nextConfig;
