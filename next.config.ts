import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // Case files are opened by name at run time, so a hosted build can't tell by itself that it needs them.
  outputFileTracingIncludes: {
    "/*": ["content/{index.csv,cases/*/case.md,interviews/*.yaml,journeys/*.yaml,learn/**/*,drills/**/*.md}"],
  },
};

export default nextConfig;
