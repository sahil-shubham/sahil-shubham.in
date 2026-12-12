import type { ImageMetadata } from "astro";
import bhattiLogo from "../assets/logos/bhatti.svg";
import githubLogo from "../assets/logos/github.svg";
import pileLogo from "../assets/logos/pile.svg";
import rightHandCrewLogo from "../assets/logos/right-hand-crew.svg";
import spoilerLogo from "../assets/logos/spoiler.svg";
import bhattiPreview from "../assets/previews/bhatti.webp";
import pilePreview from "../assets/previews/pile.webp";
import rightHandCrewPreview from "../assets/previews/right-hand-crew.webp";
import spoilerPreview from "../assets/previews/spoiler.webp";
import unrotPreview from "../assets/previews/unrot.webp";

export interface Project {
  name: string;
  description: string;
  href: string;
  logo: typeof bhattiLogo;
  /** Screenshot of `href`, shown on hover. Re-capture when the site changes. */
  preview: ImageMetadata;
}

export const projects: Project[] = [
  {
    name: "bhatti",
    description: "Self-hosted microVMs for agents",
    href: "https://bhatti.sh",
    logo: bhattiLogo,
    preview: bhattiPreview,
  },
  {
    // Spelled exactly as the trade name: Meta's display-name review matches it against this page.
    name: "Right Hand Crew",
    description: "A WhatsApp back office for transporters",
    href: "https://righthandcrew.ai",
    logo: rightHandCrewLogo,
    preview: rightHandCrewPreview,
  },
  {
    name: "spoiler",
    description: "Session replays as searchable text",
    href: "https://spoiler.sh",
    logo: spoilerLogo,
    preview: spoilerPreview,
  },
  {
    name: "pile",
    description: "Daily writing in plain Markdown files",
    href: "https://pile.quest",
    logo: pileLogo,
    preview: pilePreview,
  },
  {
    name: "unrot",
    description: "Saved reels and tweets, sorted by intent",
    href: "https://github.com/sahil-shubham/unrot",
    logo: githubLogo,
    preview: unrotPreview,
  },
];
