import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["@electric-sql/pglite", "pg"],
  outputFileTracingIncludes: {
    "/**": ["./db/**/*.sql"],
    "/api/card/[id]": ["./node_modules/@fontsource/anton/files/anton-latin-400-normal.woff", "./node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-normal.woff"],
    "/api/card/[id]/print": ["./src/assets/cards/*.webp", "./node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-800-italic.woff", "./node_modules/@fontsource/barlow-condensed/files/barlow-condensed-latin-600-italic.woff"],
  },
  poweredByHeader: false,
  async rewrites() {
    // Keep per-address favicons without using Next.js's reserved favicon.ico metadata path.
    return [{ source: "/favicon.ico", destination: "/browser-icon" }];
  },
  async headers() {
    const common = [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
    ];
    return [
      // Age documents embed inside the reviewer's own page only.
      { source: "/api/verify/doc/:id", headers: [{ key: "X-Frame-Options", value: "SAMEORIGIN" }, ...common] },
      // The notification worker updates as soon as a new version ships.
      { source: "/sw.js", headers: [{ key: "Cache-Control", value: "no-cache" }, { key: "Content-Type", value: "application/javascript; charset=utf-8" }] },
      { source: "/((?!api/verify/doc/).*)", headers: [{ key: "X-Frame-Options", value: "DENY" }, ...common] },
    ];
  },
};

export default nextConfig;
