import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Firebase Hosting / Cloud Run static assets: Next image optimizer is not
  // available for all hosting setups (live /brand logo returned 403 via
  // /_next/image). Serve originals directly.
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
