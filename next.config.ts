import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pdf-parse", "pdfjs-dist"],
  // Serve runtime-uploaded files. This runs in the `afterFiles` phase, so on the
  // server/dev the static `public/uploads/*` is served first; only when the file
  // isn't in the read-only bundle (packaged desktop) does it fall through to the
  // handler that reads from the writable data dir.
  async rewrites() {
    return [{ source: "/uploads/:path*", destination: "/api/uploads/:path*" }];
  },
};

export default nextConfig;
