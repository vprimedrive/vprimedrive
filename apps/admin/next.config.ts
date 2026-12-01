import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  transpilePackages: ["@vprime/core"],
  images: { remotePatterns: [{ protocol: "https", hostname: "**.supabase.co" }] },
};

export default nextConfig;
