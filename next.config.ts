import type { NextConfig } from "next";

const API_URL = (process.env.AATHLYTX_API_URL ?? "http://127.0.0.1:8000").replace(/\/$/, "");

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Biometric terminals (ZKTeco / eSSL ADMS push) call /iclock/* — keep those paths exact.
  skipTrailingSlashRedirect: true,
  // Terminals and middleware may keep pointing at this host: their traffic goes straight
  // to the API, which owns the gate pipeline (ADMS has no auth header; the webhook is HMAC-signed).
  async rewrites() {
    return [
      { source: "/iclock/:path*", destination: `${API_URL}/iclock/:path*` },
      { source: "/api/biometric/events", destination: `${API_URL}/api/v1/biometric/events` },
    ];
  },
};

export default nextConfig;
