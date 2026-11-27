import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  output: "standalone",
  turbopack: { root: process.cwd() },
  images: { unoptimized: true },
  devIndicators: false,
  async rewrites() {
    const backend = process.env.CHIPS_BACKEND_ORIGIN ?? "http://127.0.0.1:5202";
    return [{ source: "/api/:path*", destination: new URL("/:path*", backend).href }];
  },
};

export default config;
