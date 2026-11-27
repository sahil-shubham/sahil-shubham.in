# sahil-shubham.in

Personal site: one page with an about, a short list of projects and links, over an ASCII lotus that opens on load.
Built with Astro 7 as a static site and deployed on Cloudflare Pages.

## Develop

```sh
pnpm install
pnpm dev          # Astro 7 runs the dev server in the background; `pnpm astro dev stop` stops it
pnpm check        # astro check (types + templates)
pnpm build        # static output in dist/
pnpm bench        # build, then measure load, frame rate, main-thread cost and away-and-back in one headless Chrome
```

## Where things live

| Path | What |
| --- | --- |
| `src/content/about.md` | The about text. `*italics*` are set in Besley |
| `src/data/projects.ts` | Projects: name, tagline, link, logo and hover preview. Right Hand Crew is listed by its exact trade name |
| `src/assets/logos/`, `src/assets/previews/` | Project logos (SVG) and preview screenshots (2x captures of a 1280×800 window) |
| `src/data/site.ts` | Name, links, resume path |
| `src/lib/bloom/flower.ts` | The flower: petals as sampled 3D surfaces, splatted into text cells with a depth test |
| `src/lib/bloom/bloom.ts` | The backdrop: grid, timeline, glyph atlas, and repainting only the cells that change |
| `scripts/bench.ts` | The benchmark. `--baseline <url>` measures another site in the same run |
| `src/lib/plate/`, `src/components/Plate.astro` | The earlier RGB-dither landscape plate. Not mounted, kept to come back to |
| `src/content/posts/` | 2021 posts, still served at their old `/posts/<slug>/` URLs |
| `public/_redirects` | Cloudflare Pages redirects for retired URLs |
| `public/resume.pdf` | Resume |

## The opening

The name develops letter by letter, large, at the centre of the screen while the flower opens behind it. Once the
flower is open (about 3s in), `Bloom` sets `data-flower="open"` on `<html>`: the name glides up into the top-left
corner and the panel and content rise in after it. Without JS or with `prefers-reduced-motion`, everything is simply in
place. If the flower can't start, the flag is set at once so the content never waits on it.

## The flower

- On load it rises in and opens, outer petals first, then breathes and turns slowly.
- Each cell holds one glyph from `.:-=+*#%@`, picked by the petal's lighting through a 4×4 ordered dither.
- Where one petal passes in front of another the cell is left dark, which draws the petal outlines.
- The text sits on a dark panel the flower shows faintly through (blurred on desktop; no blur on phones, where
  re-blurring an animated canvas every frame is expensive).
- Glyphs come from a pre-drawn atlas, petal sampling scales with screen size, and a frame repaints only the cells
  whose glyph changed. It draws every frame while something moves and 15fps when idle, slowing further where a
  frame is expensive. Coming back to a hidden tab repaints once and starts the frame-rate estimate afresh. With
  `prefers-reduced-motion` it draws the open flower once.
- The canvas is sized to the large viewport (`lvh`), so the iOS toolbar collapsing on scroll doesn't resize it.

## Project previews

Hovering a project grows a screenshot of its site out of the link (after uiw.tf/link-preview). The images have no
`src` until a mouse first reaches the list, so phones never download them. When a site changes, replace its image
with a fresh capture (headless Chrome at `--window-size=1280,800 --force-device-scale-factor=2`).

Type after astro-chiri: Inter for text, Besley italic for the name and for emphasis (both via Fontsource).
