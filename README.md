# sahil-shubham.in

Personal site: one page with a short about, the things I'm building, and a line of links, on ink blue, with
interaction sounds. Built with Astro 7 as a static site and deployed on Cloudflare Pages.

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
| `src/data/site.ts` | Name, description and the footer links |
| `src/assets/logos/`, `src/assets/previews/` | Project logos (SVG) and preview screenshots (2x captures of a 1280×800 window) |
| `src/assets/fonts/` | Inter 4.1 (upright and italic), subset to Latin with its optical size axis and alternate letterforms kept, and its licence |
| `src/lib/sound.ts`, `src/components/SoundToggle.astro` | The sound setting and its switch; cuelume is bound in `src/layouts/Base.astro` |
| `scripts/bench.ts` | The benchmark. `--baseline <url>` measures another site in the same run, `--only <name>` one scenario |
| `src/lib/plate/`, `src/components/Plate.astro` | An earlier RGB-dither landscape plate. Not mounted, kept to come back to |
| `src/content/posts/` | 2021 posts, still served at their old `/posts/<slug>/` URLs |
| `public/_redirects` | Cloudflare Pages redirects for retired URLs |
| `public/resume.pdf` | Resume. Not linked from the page until it's updated |

## Layout

The name sits at the top of a narrow column, then the about, then the projects in a grid (three across on desktop,
two on phones). Each project is its logo and name, with its description under them on the same left edge. One
centred line of links closes the page. It fits one screen on desktop; on a phone the links sit just below the fold.

## Sounds

Interaction sounds come from [cuelume](https://cuelume.dev), on its default theme (glass, wood and air). Links are
marked with `data-cuelume-*` attributes: project and footer links tap, links between pages navigate. A mouse reaching
a project plays a select a little quieter than a click (`src/components/Projects.astro`); browsers keep a page silent
until its first click or key press, so hovers before that don't sound. Nothing plays by itself. The speaker icon at
the end of the footer turns sounds off and on (turning on plays the switch's cue, which also starts audio), and the
choice is kept in `localStorage`. On an iPhone, the Ring/Silent switch mutes them too.

## Project previews

Hovering a project grows a screenshot of its site out of the link (after uiw.tf/link-preview). The images have no
`src` until a mouse first reaches a list, so phones never download them. When a site changes, replace its image
with a fresh capture (headless Chrome at `--window-size=1280,800 --force-device-scale-factor=2`).

Type: Inter throughout, 15px, at its display optical size (`opsz` 32) with `cv01 cv03 cv04 ss03 cpsp`, as shud.in sets
it; the name is the same size, semibold. The Fontsource build drops those letterforms, so the font is self-hosted;
regenerate a subset with `pyftsubset` from the official `InterVariable.woff2`, keeping those features.
