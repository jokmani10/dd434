import path from "path";

import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // LAN dev (e.g. phone on same Wi‑Fi): allow Turbopack HMR from this host.
  allowedDevOrigins: ["10.5.0.2"],
  // Lockfile under the user home can make Turbopack pick the wrong root; pin to this app.
  turbopack: {
    root: path.resolve(process.cwd()),
  },
  // Ensure committed BIN data is included in the serverless bundle (Vercel).
  outputFileTracingIncludes: {
    "/api/sort": [
      "./data/ranges.csv",
      "./data/bin_overrides.csv",
      "./data/bin_overrides_extra.csv",
    ],
  },
};

export default nextConfig;
