/** @type {import('next').NextConfig} */
const API = process.env.TRACELAB_API_URL ?? "http://127.0.0.1:8000";

const nextConfig = {
  reactStrictMode: true,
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
