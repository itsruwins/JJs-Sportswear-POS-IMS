import type { NextConfig } from "next";

// Product photos live in Supabase storage; next/image may resize those and nothing else.
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

const nextConfig: NextConfig = {
  images: {
    remotePatterns: supabaseUrl ? [new URL("/storage/v1/object/public/product-images/**", supabaseUrl)] : [],
  },
  // Lets a phone or tablet on the shop's Wi-Fi open the dev server by its network address
  // (http://192.168.x.x:3000). Without it the page shows but no button works. Development only.
  allowedDevOrigins: ["192.168.*.*", "10.*.*.*"],
  // The design studio's server actions read the blank garments from disk and send them to FLUX.
  outputFileTracingIncludes: {
    "/design": ["./public/design-blanks/**/*"],
  },
  // The dev terminal prints server actions with what was sent to them, which includes typed passwords.
  logging: { serverFunctions: false },
  experimental: {
    serverActions: {
      // Receipt photos for the POS reader (shrunk to 1800px in the browser; the action allows 4 MB).
      bodySizeLimit: "5mb",
    },
  },
};

export default nextConfig;
