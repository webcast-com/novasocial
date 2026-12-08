import type { NextConfig } from "next";

/**
 * GitHub Pages build.
 *
 * The site is a fully static export: there is no Node server in production.
 * Everything dynamic (auth, data, realtime, uploads) is handled by Supabase
 * straight from the browser, so `out/` can be served by Pages as-is.
 *
 * `CNAME` in `public/` points the deployment at https://nova.hyper.co.ke.
 */
const nextConfig: NextConfig = {
  output: "export",
  images: { unoptimized: true },
  trailingSlash: true,
  // The sandbox preview serves the dev server through a proxied host; allow it
  // so the HMR client and dev assets load inside the preview iframe.
  allowedDevOrigins: ["*.e2b.app", "localhost:3000"],
};

export default nextConfig;
