# sahil-shubham.in

Personal site: one page with a short about, the things I'm building, and a line of links, on ink blue over a faint
12px grid, with interaction sounds. Built with Astro 7 as a static site and deployed on Cloudflare Pages.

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
| `src/content/about.md` | The about text |
| `src/data/projects.ts` | Projects: name, description, link, logo and hover preview. Right Hand Crew is listed by its exact trade name |
| `src/data/site.ts` | Name, the footer links, resume path |
| `src/assets/logos/`, `src/assets/previews/` | Project logos (SVG) and preview screenshots (2x captures of a 1280×800 window) |
| `src/lib/sound.ts`, `src/components/SoundToggle.astro` | The sound setting and its switch; cuelume is bound in `src/layouts/Base.astro` |
| `scripts/bench.ts` | The benchmark. `--baseline <url>` measures another site in the same run, `--only <name>` one scenario |
| `src/lib/plate/`, `src/components/Plate.astro` | An earlier RGB-dither landscape plate. Not mounted, kept to come back to |
| `src/content/posts/` | 2021 posts, still served at their old `/posts/<slug>/` URLs |
| `public/_redirects` | Cloudflare Pages redirects for retired URLs |
| `public/resume.pdf` | Resume |

## Layout

The name sits at the top of a narrow column, then the about, then the projects in a grid (three across on desktop,
two on phones). Each project is its logo and name, with its description under them on the same left edge. One
centred line of links closes the page. The whole page fits one screen on desktop and on a phone with Safari's
toolbars showing.

## Sounds

Interaction sounds come from [cuelume](https://cuelume.dev), on its default theme (glass, wood and air). Links are
marked with `data-cuelume-*` attributes: project links tap, footer links tap subtly,
links between pages navigate. Nothing sounds on hover or by itself. The footer's Sound switch turns them off, and the
choice is kept in `localStorage`.

## Project previews

Hovering a project grows a screenshot of its site out of the link (after uiw.tf/link-preview). The images have no
`src` until a mouse first reaches a list, so phones never download them. When a site changes, replace its image
with a fresh capture (headless Chrome at `--window-size=1280,800 --force-device-scale-factor=2`).

Type: Inter throughout (via Fontsource), 15px; the name is 20px semibold.
