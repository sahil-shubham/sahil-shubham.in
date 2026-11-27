/**
 * A lotus-like bloom in 3D, rasterised into a grid of text cells.
 *
 * Each petal is a cupped, spoon-shaped surface sampled on a (u, v) grid:
 * u runs base to tip, v across the width. A petal hangs off the flower's axis
 * at its own azimuth and tilts outwards by an opening angle, so one number per
 * layer takes the whole flower from bud to bloom. Samples are projected
 * orthographically and splatted into cells with a depth test; each cell keeps
 * the lighting of its front-most sample.
 */

export interface Cells {
  cols: number;
  rows: number;
  /** Cell size in px. */
  cw: number;
  ch: number;
  /** Position of the first column's left edge and first row's top edge, in px. */
  ox: number;
  oy: number;
}

export interface View {
  /** Where the flower's base projects to, in px. */
  cx: number;
  cy: number;
  /** px per flower unit; the outer petals are about one unit long. */
  scale: number;
  yaw: number;
  /** How far the camera looks down onto the flower, in radians. */
  pitch: number;
}

export const EMPTY = 0;
export const PETAL = 1;
export const HEART = 2;
export const STAMEN = 3;

interface Layer {
  count: number;
  length: number;
  width: number;
  /** Distance of the petal base from the axis, and its height. */
  radius: number;
  height: number;
  /** Tilt from the axis in a closed bud and in full bloom, radians. */
  closed: number;
  open: number;
  /** How strongly the edges curl in, and how far the tip rolls back once open. */
  cup: number;
  curl: number;
  /** Offset of this layer's petals, as a fraction of the gap between them. */
  turn: number;
}

export const LAYERS: readonly Layer[] = [
  { count: 8, length: 1, width: 0.33, radius: 0.1, height: 0, closed: 0.16, open: 1.22, cup: 0.5, curl: 0.24, turn: 0 },
  { count: 8, length: 0.82, width: 0.29, radius: 0.08, height: 0.04, closed: 0.1, open: 0.86, cup: 0.58, curl: 0.12, turn: 0.5 },
  { count: 6, length: 0.6, width: 0.25, radius: 0.05, height: 0.08, closed: 0.05, open: 0.44, cup: 0.62, curl: 0.04, turn: 0.25 },
];

interface Petal {
  layer: number;
  phi: number;
  length: number;
  width: number;
  tint: number;
}

/** Samples per cell a petal covers on screen; enough that no cell inside it is left empty. */
const DENSITY = 1.7;
const MAX_NU = 72;
const MAX_NV = 41;
const HEART_Y = 0.06;
const HEART_R = 0.12;
const STAMENS = 24;
/** Owner ids for the parts that are not petals (petals are 1 + their index). */
const HEART_OWNER = 1000;
const STAMEN_OWNER = 1001;

// Light from the upper left, towards the viewer, in view space (y up, z towards the camera).
const LIGHT = (() => {
  const v = [-0.42, 0.72, 0.56];
  const n = Math.hypot(v[0]!, v[1]!, v[2]!);
  return v.map((x) => x / n) as [number, number, number];
})();

export class Flower {
  depth = new Float32Array(0);
  light = new Float32Array(0);
  kind = new Uint8Array(0);
  /** Which surface each cell shows, so the renderer can find where one petal passes in front of another. */
  owner = new Uint16Array(0);

  private readonly petals: Petal[] = [];
  private readonly stamens: number[] = [];
  // One petal's sample grid in world space, reused for every petal.
  private readonly gx = new Float32Array(MAX_NU * MAX_NV);
  private readonly gy = new Float32Array(MAX_NU * MAX_NV);
  private readonly gz = new Float32Array(MAX_NU * MAX_NV);

  private cells!: Cells;
  private view!: View;
  private cosYaw = 1;
  private sinYaw = 0;
  private cosPitch = 1;
  private sinPitch = 0;

  constructor(random: () => number = Math.random) {
    LAYERS.forEach((layer, l) => {
      for (let i = 0; i < layer.count; i++) {
        this.petals.push({
          layer: l,
          phi: (Math.PI * 2 * (i + layer.turn)) / layer.count + (random() - 0.5) * 0.12,
          length: layer.length * (0.94 + random() * 0.12),
          width: layer.width * (0.92 + random() * 0.16),
          tint: (random() - 0.5) * 0.08,
        });
      }
    });
    for (let i = 0; i < STAMENS; i++) {
      const a = (Math.PI * 2 * i) / STAMENS + random() * 0.2;
      this.stamens.push(a, 0.13 + random() * 0.06, HEART_Y + 0.07 + random() * 0.05);
    }
  }

  /** Rasterises the flower. `open` is 0 (bud) to 1 (bloom) per layer; `breath` gently sways the petals. */
  raster(cells: Cells, view: View, open: ArrayLike<number>, breath: number) {
    const n = cells.cols * cells.rows;
    if (this.depth.length !== n) {
      this.depth = new Float32Array(n);
      this.light = new Float32Array(n);
      this.kind = new Uint8Array(n);
      this.owner = new Uint16Array(n);
    }
    this.depth.fill(-Infinity);
    this.kind.fill(EMPTY);
    this.cells = cells;
    this.view = view;
    this.cosYaw = Math.cos(view.yaw);
    this.sinYaw = Math.sin(view.yaw);
    this.cosPitch = Math.cos(view.pitch);
    this.sinPitch = Math.sin(view.pitch);

    this.petals.forEach((petal, i) => this.petal(petal, i + 1, open[petal.layer] ?? 1, breath));
    this.heart();
  }

  /** Projects a world point and normal, and keeps it if it is the nearest so far in its cell. */
  private splat(x: number, y: number, z: number, nx: number, ny: number, nz: number, kind: number, owner: number, base: number) {
    const { cosYaw, sinYaw, cosPitch, sinPitch, view, cells } = this;
    const x1 = x * cosYaw + z * sinYaw;
    const z1 = -x * sinYaw + z * cosYaw;
    const y2 = y * cosPitch - z1 * sinPitch;
    const z2 = y * sinPitch + z1 * cosPitch;
    const c = Math.floor((view.cx + x1 * view.scale - cells.ox) / cells.cw);
    const r = Math.floor((view.cy - y2 * view.scale - cells.oy) / cells.ch);
    if (c < 0 || r < 0 || c >= cells.cols || r >= cells.rows) return;
    const i = r * cells.cols + c;
    if (z2 <= this.depth[i]!) return;

    // Lighting, two-sided: a petal seen from behind is lit from its other face, and is darker.
    let mx = nx * cosYaw + nz * sinYaw;
    const mz1 = -nx * sinYaw + nz * cosYaw;
    let my = ny * cosPitch - mz1 * sinPitch;
    let mz = ny * sinPitch + mz1 * cosPitch;
    let back = 1;
    if (mz < 0) {
      mx = -mx;
      my = -my;
      mz = -mz;
      back = 0.55;
    }
    const diffuse = Math.max(0, mx * LIGHT[0] + my * LIGHT[1] + mz * LIGHT[2]);
    this.depth[i] = z2;
    this.kind[i] = kind;
    this.owner[i] = owner;
    this.light[i] = Math.max(0, Math.min(1, (base + 0.6 * diffuse) * back));
  }

  private petal(p: Petal, owner: number, open: number, breath: number) {
    const layer = LAYERS[p.layer]!;
    const theta = layer.closed + (layer.open - layer.closed) * open + breath * 0.035 * (1 + p.layer * 0.5) * open;
    const st = Math.sin(theta);
    const ct = Math.cos(theta);
    const cphi = Math.cos(p.phi);
    const sphi = Math.sin(p.phi);
    // Axis of the petal, the direction its inner face looks (towards the flower's axis), and across.
    const ax = st * cphi;
    const ay = ct;
    const az = st * sphi;
    const mx = -ct * cphi;
    const my = st;
    const mz = -ct * sphi;
    const tx = -sphi;
    const tz = cphi;
    const bx = layer.radius * cphi;
    const by = layer.height;
    const bz = layer.radius * sphi;
    const curl = layer.curl * open;
    const cup = layer.cup * (1 - 0.35 * open);
    const { gx, gy, gz, view, cells } = this;
    // Sample density follows the petal's size on screen: phones do a fraction of a desktop's work.
    const NU = Math.min(MAX_NU, Math.max(8, Math.ceil(((p.length * view.scale) / cells.ch) * DENSITY)));
    const NV = Math.min(MAX_NV, Math.max(5, Math.ceil(((2 * p.width * view.scale) / cells.cw) * DENSITY)));

    for (let iu = 0; iu < NU; iu++) {
      const u = iu / (NU - 1);
      // Narrow at the base, widest past the middle, pointed at the tip.
      const w = p.width * (0.2 + 0.8 * Math.pow(Math.sin(Math.PI * u), 0.75)) * (1 - u ** 8);
      const along = p.length * u;
      const bend = -curl * p.length * u * u;
      for (let iv = 0; iv < NV; iv++) {
        const v = -1 + (2 * iv) / (NV - 1);
        const lat = v * w;
        const lift = cup * v * v * w + bend;
        const k = iu * NV + iv;
        gx[k] = bx + ax * along + tx * lat + mx * lift;
        gy[k] = by + ay * along + my * lift;
        gz[k] = bz + az * along + tz * lat + mz * lift;
      }
    }

    for (let iu = 0; iu < NU; iu++) {
      const u = iu / (NU - 1);
      const u0 = Math.max(0, iu - 1) * NV;
      const u1 = Math.min(NU - 1, iu + 1) * NV;
      // Dark where the petals crowd at the base, glowing towards the translucent tips.
      const base = 0.04 + 0.42 * u ** 1.4 + p.tint - p.layer * 0.05;
      for (let iv = 0; iv < NV; iv++) {
        const k = iu * NV + iv;
        const v0 = Math.max(0, iv - 1);
        const v1 = Math.min(NV - 1, iv + 1);
        const dux = gx[u1 + iv]! - gx[u0 + iv]!;
        const duy = gy[u1 + iv]! - gy[u0 + iv]!;
        const duz = gz[u1 + iv]! - gz[u0 + iv]!;
        const dvx = gx[iu * NV + v1]! - gx[iu * NV + v0]!;
        const dvy = gy[iu * NV + v1]! - gy[iu * NV + v0]!;
        const dvz = gz[iu * NV + v1]! - gz[iu * NV + v0]!;
        // dv × du points out of the inner face, the one that catches the light in bloom.
        let nx = dvy * duz - dvz * duy;
        let ny = dvz * dux - dvx * duz;
        let nz = dvx * duy - dvy * dux;
        const len = Math.hypot(nx, ny, nz) || 1;
        nx /= len;
        ny /= len;
        nz /= len;
        this.splat(gx[k]!, gy[k]!, gz[k]!, nx, ny, nz, PETAL, owner, base);
      }
    }
  }

  /** The seed head, a small dome, ringed by stamens. */
  private heart() {
    for (let a = 0; a <= 8; a++) {
      const lat = (a / 8) * (Math.PI / 2);
      const ring = Math.max(1, Math.round(28 * Math.sin(lat)));
      for (let b = 0; b < ring; b++) {
        const lon = (Math.PI * 2 * b) / ring;
        const nx = Math.sin(lat) * Math.cos(lon);
        const ny = Math.cos(lat);
        const nz = Math.sin(lat) * Math.sin(lon);
        this.splat(nx * HEART_R, HEART_Y + ny * HEART_R, nz * HEART_R, nx, ny, nz, HEART, HEART_OWNER, 0.2);
      }
    }
    const s = this.stamens;
    for (let i = 0; i < s.length; i += 3) {
      const a = s[i]!;
      const r = s[i + 1]!;
      this.splat(Math.cos(a) * r, s[i + 2]!, Math.sin(a) * r, 0, 1, 0, STAMEN, STAMEN_OWNER, 0.5);
    }
  }
}
