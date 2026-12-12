/** @type {import('next').NextConfig} */
const API = process.env.TRACELAB_API_URL ?? "http://127.0.0.1:8000";

const nextConfig = {
  reactStrictMode: true,
  // `next dev` and `next build` share .next by default; a build while the dev
  // server runs corrupts it. Test builds set NEXT_DIST_DIR to keep them apart.
  distDir: process.env.NEXT_DIST_DIR || ".next",
  // the locked contract lives in /packages/types as plain TypeScript
  transpilePackages: ["@tracelab/types"],
  // same-origin proxy to FastAPI: no CORS, one URL for the browser
  async rewrites() {
    return [{ source: "/api/:path*", destination: `${API}/api/:path*` }];
  },
  experimental: {
    // traces of long programs can take a while inside the sandbox
    proxyTimeout: 120_000,
  },
};

export default nextConfig;
