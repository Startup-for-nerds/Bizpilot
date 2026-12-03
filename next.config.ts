import type { NextConfig } from "next";

// Production safety (Security.md §20): a production deployment without Supabase settings would silently
// start in demo mode. Fail the build instead. Local `npm run build` without settings still works (demo).
const isProductionDeploy = process.env.VERCEL_ENV === "production" || process.env.BIZPILOT_REQUIRE_SUPABASE === "1";
if (isProductionDeploy && (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY)) {
  throw new Error("NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY must be set for a production build.");
}

// Security headers on every response (Security.md §14). The Content-Security-Policy is set per request
// in middleware.ts because it carries a fresh nonce.
const securityHeaders = [
  { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // Camera allowed for this site only (receipt photos); microphone and location blocked.
  { key: "Permissions-Policy", value: "camera=(self), microphone=(), geolocation=(), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  poweredByHeader: false,
  productionBrowserSourceMaps: false,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};

export default nextConfig;
