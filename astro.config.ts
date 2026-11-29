import { defineConfig, fontProviders } from "astro/config";
import sitemap from "@astrojs/sitemap";

// Type: Inter 4.1 for everything, self-hosted (src/assets/fonts) because the Fontsource build drops the alternate
// letterforms the body text uses.
export default defineConfig({
  site: "https://sahil-shubham.in",
  integrations: [sitemap()],
  devToolbar: { enabled: false },
  fonts: [
    {
      provider: fontProviders.local(),
      name: "Inter",
      cssVariable: "--font-sans",
      fallbacks: ["-apple-system", "system-ui", "sans-serif"],
      options: {
        variants: [
          { src: ["./src/assets/fonts/InterVariable-latin.woff2"], weight: "100 900", style: "normal" },
          { src: ["./src/assets/fonts/InterVariable-Italic-latin.woff2"], weight: "100 900", style: "italic" },
        ],
      },
    },
  ],
  markdown: {
    shikiConfig: { theme: "vesper" },
  },
});
