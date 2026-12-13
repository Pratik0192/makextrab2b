import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  serverExternalPackages: ["puppeteer"],
  eslint: {
    ignoreDuringBuilds: true,
  },
  allowedDevOrigins: [
    "https://validly-gyral-macie.ngrok-free.dev",
  ],
};

export default nextConfig;
