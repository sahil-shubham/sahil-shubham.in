# sahil-shubham.in

Personal site: a short introduction, previous roles, and an index of projects on one page.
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
| `src/content/about.md` | The about text |
| `src/data/experience.ts` | Previous roles, company descriptions and the extra text under Details |
| `src/data/projects.ts` | Projects: name, description, link, logo and hover preview. Right Hand Crew is listed by its exact trade name |
| `src/data/site.ts` | Name, description and contact links |
| `src/assets/logos/`, `src/assets/previews/` | Project logos (SVG) and preview screenshots (2x captures of a 1280×800 window) |
| `src/assets/fonts/` | Inter 4.1 (upright and italic), subset to Latin with its optical size axis and alternate letterforms kept, and its licence |
| `scripts/bench.ts` | The benchmark. `--baseline <url>` measures another site in the same run, `--only <name>` one scenario |
| `src/lib/plate/`, `src/components/Plate.astro` | An earlier RGB-dither landscape plate. Not mounted, kept to come back to |
| `src/content/posts/` | 2021 posts, still served at their old `/posts/<slug>/` URLs |
| `public/_redirects` | Cloudflare Pages redirects for retired URLs |
| `public/resume.pdf` | Resume. Not linked from the page until it's updated |

## Layout

Previously shows each company, role, years and a one-line description. Details reveals the work behind
each role. Phones use shorter descriptions, put contact links below the name and show each project’s
description below its title. The whole project row is a link. The default view fits one screen on
desktop and on a 390×664 phone.

## Sounds

[cuelume](https://cuelume.dev) provides the tap for links, quiet project hover cues and the sounds for
opening and closing Details. Nothing plays on arrival. The speaker in the header mutes sounds
across the site and remembers the setting in this browser.

## Project previews

Hovering a project grows a screenshot of its site out of the link (after uiw.tf/link-preview). The images have no
`src` until a mouse first reaches a list, so phones never download them. When a site changes, replace its image
with a fresh capture (headless Chrome at `--window-size=1280,800 --force-device-scale-factor=2`).

Type: Inter throughout, 15px, at its display optical size (`opsz` 32) with `cv01 cv03 cv04 ss03 cpsp`, as shud.in sets
it; the name is the same size, semibold. The Fontsource build drops those letterforms, so the font is self-hosted;
regenerate a subset with `pyftsubset` from the official `InterVariable.woff2`, keeping those features.
