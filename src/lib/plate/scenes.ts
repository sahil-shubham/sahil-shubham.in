/**
 * A plate is one procedural landscape. Coordinates are fractions of the frame:
 * x runs left to right, y runs top to bottom. Colours are sRGB hex; the shader
 * dithers them down to the eight RGB primaries.
 */
export interface Scene {
  label: string;
  sky: { top: string; mid: string; low: string };
  /** Sun or moon. `r` is a fraction of the frame height. */
  sun: { x: number; y: number; r: number; color: string };
  ridges: {
    count: number;
    /** y of the nearest ridge's foot. */
    base: number;
    /** How far above `base` the farthest ridge sits. */
    spread: number;
    amp: number;
    freq: number;
    /** 0 = rolling hills, 1 = sharp crests. */
    ridged: number;
    /** 0 = off; otherwise the height at which tops flatten into mesas. */
    mesa: number;
    seed: number;
    near: string;
    far: string;
    /** Light caught on the crests. */
    rim: string;
  };
  sea?: { level: number; color: string; shimmer: number };
  air: { clouds: number; wind: number; stars: number; embers: number };
}

export const scenes = {
  night: {
    label: "Night",
    sky: { top: "#00000a", mid: "#0c1854", low: "#2c3e90" },
    sun: { x: 0.7, y: 0.2, r: 0.045, color: "#e2e8ff" },
    ridges: {
      count: 3, base: 0.7, spread: 0.14, amp: 0.34, freq: 1.3, ridged: 0.6, mesa: 0, seed: 3,
      near: "#080b22", far: "#2c3c7c", rim: "#7080d0",
    },
    sea: { level: 0.7, color: "#060c30", shimmer: 0.7 },
    air: { clouds: 0.12, wind: 0.01, stars: 1, embers: 0 },
  },
  dawn: {
    label: "Dawn",
    sky: { top: "#1a2860", mid: "#c45a80", low: "#ffb888" },
    sun: { x: 0.32, y: 0.62, r: 0.06, color: "#ffe2b4" },
    ridges: {
      count: 3, base: 0.7, spread: 0.12, amp: 0.3, freq: 1.3, ridged: 0.55, mesa: 0, seed: 7,
      near: "#1e1232", far: "#8c6ca2", rim: "#ffb494",
    },
    sea: { level: 0.7, color: "#3a2858", shimmer: 0.8 },
    air: { clouds: 0.3, wind: 0.012, stars: 0.15, embers: 0 },
  },
  day: {
    label: "Day",
    sky: { top: "#0a40ff", mid: "#4a90ff", low: "#cfeaff" },
    sun: { x: 0.74, y: 0.17, r: 0.045, color: "#ffffff" },
    ridges: {
      count: 3, base: 0.7, spread: 0.12, amp: 0.34, freq: 1.3, ridged: 0.6, mesa: 0, seed: 11,
      near: "#14324c", far: "#7ca8da", rim: "#ffffff",
    },
    sea: { level: 0.7, color: "#0a3aa0", shimmer: 0.9 },
    air: { clouds: 0.5, wind: 0.015, stars: 0, embers: 0 },
  },
  dusk: {
    label: "Dusk",
    sky: { top: "#160a40", mid: "#b0346e", low: "#ff9440" },
    sun: { x: 0.5, y: 0.6, r: 0.08, color: "#ffd860" },
    ridges: {
      count: 3, base: 0.7, spread: 0.12, amp: 0.3, freq: 1.3, ridged: 0.65, mesa: 0, seed: 5,
      near: "#22091f", far: "#6c2c5c", rim: "#ff8452",
    },
    sea: { level: 0.7, color: "#3c1238", shimmer: 0.9 },
    air: { clouds: 0.25, wind: 0.012, stars: 0.1, embers: 0 },
  },
  /** bhatti: a furnace glowing behind black crests. */
  kiln: {
    label: "Kiln",
    sky: { top: "#24040e", mid: "#4a0a08", low: "#ff5a14" },
    sun: { x: 0.5, y: 0.95, r: 0.32, color: "#ff6a18" },
    ridges: {
      count: 3, base: 0.86, spread: 0.2, amp: 0.34, freq: 1.8, ridged: 1, mesa: 0, seed: 17,
      near: "#0c0202", far: "#3a0e08", rim: "#ff7a30",
    },
    air: { clouds: 0, wind: 0, stars: 0.4, embers: 1 },
  },
  /** pile: layered strata, flat tops, warm light. */
  strata: {
    label: "Strata",
    sky: { top: "#241038", mid: "#d0682a", low: "#ffe0a0" },
    sun: { x: 0.28, y: 0.34, r: 0.05, color: "#fff4d0" },
    ridges: {
      count: 5, base: 0.94, spread: 0.42, amp: 0.24, freq: 1.0, ridged: 0.3, mesa: 0.5, seed: 23,
      near: "#2a0a02", far: "#f0b070", rim: "#fff0c0",
    },
    air: { clouds: 0.1, wind: 0.008, stars: 0, embers: 0 },
  },
  /** spoiler: open water and a low island, the blue of spoiler.sh. */
  shore: {
    label: "Shore",
    sky: { top: "#0838ff", mid: "#3a7cff", low: "#b8dcff" },
    sun: { x: 0.22, y: 0.2, r: 0.04, color: "#ffffff" },
    ridges: {
      count: 2, base: 0.6, spread: 0.03, amp: 0.1, freq: 2, ridged: 0.3, mesa: 0, seed: 31,
      near: "#2a5aa0", far: "#6a98d8", rim: "#e0f0ff",
    },
    sea: { level: 0.6, color: "#0828a0", shimmer: 1 },
    air: { clouds: 0.4, wind: 0.02, stars: 0, embers: 0 },
  },
  /** unrot: green hills after rain. */
  meadow: {
    label: "Meadow",
    sky: { top: "#144a80", mid: "#6cb4c8", low: "#eef6c4" },
    sun: { x: 0.8, y: 0.28, r: 0.05, color: "#fff8c8" },
    ridges: {
      count: 4, base: 0.95, spread: 0.36, amp: 0.2, freq: 1.0, ridged: 0, mesa: 0, seed: 41,
      near: "#0e4a1a", far: "#78b494", rim: "#d0ff90",
    },
    air: { clouds: 0.35, wind: 0.012, stars: 0, embers: 0 },
  },
} satisfies Record<string, Scene>;

export type SceneKey = keyof typeof scenes;

/** The home plate follows the visitor's clock. */
export function sceneForHour(hour: number): SceneKey {
  if (hour >= 5 && hour < 8) return "dawn";
  if (hour >= 8 && hour < 17) return "day";
  if (hour >= 17 && hour < 20) return "dusk";
  return "night";
}
