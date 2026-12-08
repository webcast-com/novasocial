// Next.js configuration used ONLY by the GitHub Pages workflow.
//
// Both this file and `next.config.ts` produce a static export; this one exists
// so the `.github/workflows/nextjs.yml` build can opt into a `basePath`.
//
// The production site is served from the custom domain root
// (https://nova.hyper.co.ke), so `basePath` MUST stay empty there — a prefix
// makes every `_next/static/…` reference 404 and the page never hydrates.
// The `github.io/novasocial` project page is a preview of the same build and is
// only served with a prefix when the workflow explicitly asks for one:
//
//   NEXT_PUBLIC_BASE_PATH=/novasocial  → https://webcast-com.github.io/novasocial
//   (unset)                            → https://nova.hyper.co.ke
import type { NextConfig } from "next";

const basePath = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
  basePath,
  assetPrefix: basePath || undefined,
  // Keep the sandbox preview proxy working when this config is used locally.
  allowedDevOrigins: ["*.e2b.app", "localhost:3000"],
};

export default nextConfig;
