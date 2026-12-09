import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Emit a self-contained server bundle so the Docker runtime stage
  // only needs .next/standalone + .next/static + public.
  output: "standalone",
  // The old Coming soon page is now the whole site. Temporary (307), so the path can come back.
  redirects() {
    return [{ source: "/coming-soon", destination: "/", permanent: false }];
  },
};

export default nextConfig;
