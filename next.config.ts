import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // The sandbox preview serves the dev server through a proxied host; allow it
  // so the HMR client and dev assets load inside the preview iframe.
  allowedDevOrigins: ["*.e2b.app", "localhost:3000"],
};

export default nextConfig;
