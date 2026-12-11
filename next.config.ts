import type { NextConfig } from "next";

/**
 * FORGE Next.js configuration.
 *
 * - Cache Components is intentionally OFF (classic dynamic rendering). Every
 *   database-backed route renders at request time, so `next build` never needs
 *   a database. See docs/ARCHITECTURE.md, "Rendering model".
 * - typedRoutes turns a link to a page that does not exist into a type error.
 * - output "standalone" produces a self-contained Node.js server for hosting.
 */

const s3PublicUrl = process.env.S3_PUBLIC_URL;
const s3RemotePattern = (() => {
  if (!s3PublicUrl) return [];
  try {
    const url = new URL(s3PublicUrl);
    return [
      {
        protocol: url.protocol.replace(":", "") as "http" | "https",
        hostname: url.hostname,
        port: url.port,
        pathname: `${url.pathname.replace(/\/$/, "")}/**`,
      },
    ];
  } catch {
    return [];
  }
})();

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), interest-cohort=()",
  },
  {
    key: "Strict-Transport-Security",
    value: "max-age=63072000; includeSubDomains",
  },
];

const nextConfig: NextConfig = {
  output: "standalone",
  poweredByHeader: false,
  typedRoutes: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  images: {
    remotePatterns: s3RemotePattern,
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
