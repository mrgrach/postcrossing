// @ts-check
import { defineConfig, passthroughImageService } from "astro/config";
import react from "@astrojs/react";
import mdx from "@astrojs/mdx";

export default defineConfig({
  // Static output — deploys to any plain web host over rsync/FTP.
  output: "static",
  // Set this to your real domain; it's used for canonical URLs and the RSS feed.
  site: "https://example.com",
  // No image processing anywhere on the site, so skip the sharp dependency.
  image: { service: passthroughImageService() },
  integrations: [react(), mdx()],
  vite: {
    // cards.json is ~600KB; keep it a separate chunk so the blog pages
    // never pull it in.
    build: { assetsInlineLimit: 0 },
  },
});
