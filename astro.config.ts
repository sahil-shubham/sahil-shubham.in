import { defineConfig, fontProviders } from "astro/config";
import sitemap from "@astrojs/sitemap";

// Type: Inter for everything.
export default defineConfig({
  site: "https://sahil-shubham.in",
  integrations: [sitemap()],
  devToolbar: { enabled: false },
  fonts: [
    {
      provider: fontProviders.fontsource(),
      name: "Inter",
      cssVariable: "--font-sans",
      weights: ["300 600"],
      styles: ["normal", "italic"],
      subsets: ["latin"],
      fallbacks: ["-apple-system", "system-ui", "sans-serif"],
    },
  ],
  markdown: {
    shikiConfig: { theme: "vesper" },
  },
});
