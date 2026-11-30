import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  outputFileTracingRoot: process.cwd(),
  turbopack: {
    root: process.cwd(),
  },
  experimental: {
    // Reuse a visited page for 20 s on client navigation; server actions revalidate what they change.
    staleTimes: {
      dynamic: 20,
    },
  },
};

export default nextConfig;
