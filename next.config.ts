import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  serverExternalPackages: ["pdf-parse", "pdfjs-dist"],
  // lib/paths.ts resolves a fallback data dir via a runtime process.cwd() call,
  // which the file tracer can't statically resolve — it falls back to tracing
  // the ENTIRE project directory "just in case", which balloons the standalone
  // output by gigabytes (confirmed: pulled in the whole dist-desktop build
  // output, including every prior packaged app, into the bundle itself).
  // Excluding those paths explicitly is the documented fix.
  outputFileTracingExcludes: {
    "*": ["dist-desktop/**", ".git/**", "node_modules/.cache/**"],
  },
  // Serve runtime-uploaded files. This runs in the `afterFiles` phase, so on the
  // server/dev the static `public/uploads/*` is served first; only when the file
  // isn't in the read-only bundle (packaged desktop) does it fall through to the
  // handler that reads from the writable data dir.
  async rewrites() {
    return [{ source: "/uploads/:path*", destination: "/api/uploads/:path*" }];
  },
};

export default nextConfig;
