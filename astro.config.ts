import { defineConfig, fontProviders } from "astro/config";
import sitemap from "@astrojs/sitemap";

// Type after astro-chiri: Inter for text, Besley italic for emphasis.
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
      styles: ["normal"],
      subsets: ["latin"],
      fallbacks: ["-apple-system", "system-ui", "sans-serif"],
    },
    {
      provider: fontProviders.fontsource(),
      name: "Besley",
      cssVariable: "--font-serif",
      weights: ["400"],
      styles: ["italic"],
      subsets: ["latin"],
      fallbacks: ["Baskerville", "Georgia", "serif"],
    },
  ],
  markdown: {
    shikiConfig: { theme: "vesper" },
  },
});
