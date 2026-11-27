import { Flower, HEART, LAYERS, PETAL, type Cells, type View } from "./flower";

/**
 * Grid cell in px, anchored to the text column's left edge. Narrow screens get a finer grid: the
 * flower is about a third the size there, and on desktop's cells it would have a third the detail.
 */
const CELL = { cw: 9, ch: 12 };
const FINE_CELL = { cw: 6, ch: 8 };
const FINE_BELOW = 640;
/** Depth step (flower units) between neighbouring cells that counts as one petal in front of another. */
const EDGE_DEPTH = 0.04;

/** Petal glyphs, sparse to dense. An ordered dither picks between neighbours. */
const RAMP = ".:-=+*#%@";
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
/** Single violet ink, dark to light. Kept low so the text on top stays the brightest thing. */
const INK = ["#1c1748", "#251e60", "#2f2779", "#3a3193", "#463cab", "#5348c2", "#6258d6", "#766ee4", "#8f89ee"];
const HEART_INK = "#7d6d3c";
const STAMEN_INK = "#c9a956";
const GRID = "rgba(255,255,255,0.045)";

/** Seconds: petals open outer layer first. */
const OPEN_DELAY = [0.35, 0.8, 1.25];
const OPEN_DURATION = [2.8, 2.6, 2.4];
const REVEAL_S = 1.2;
const RISE_S = 2;
const SETTLED_S = 4.2;
/**
 * When the flower reads as open (every layer is past ~98%). Bloom then sets data-flower="open" on
 * <html>, and the page's opening carries on from there: the name moves aside, the content arrives.
 */
const OPEN_S = 3;
/** Idle frame interval: the drift is slow and the grid quantises it, so 15fps is plenty. */
const IDLE_FRAME_MS = 66;
/** Frames of history behind the cost estimate, and the most one frame may count for. */
const COST_SAMPLES = 16;
const COST_CAP_MS = 50;

/** Glyph atlas layout: every ramp glyph in every ink, then the flower's heart and stamens. */
const ATLAS_COLUMNS = 16;
const HEART_TILE = INK.length * RAMP.length;
const STAMEN_TILE = HEART_TILE + 2;
const TILES = STAMEN_TILE + 1;

const easeOut = (t: number) => 1 - (1 - t) ** 3;
const clamp01 = (t: number) => Math.max(0, Math.min(1, t));

function hash(c: number, r: number) {
  let h = Math.imul(c, 374761393) + Math.imul(r, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/**
 * The page backdrop: the cell grid, and on it a flower that rises in and opens
 * on load, then breathes and turns slowly.
 */
export class Bloom {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly flower = new Flower();
  private readonly reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  private readonly cleanup: (() => void)[] = [];
  private cells: Cells = { cols: 0, rows: 0, ...CELL, ox: 0, oy: 0 };
  /** Screen height at load without the iOS toolbars; the canvas is taller (lvh), the flower centres on this. */
  private visible = 0;
  private width = 0;
  private height = 0;
  /** Font stack for the glyphs, read from the canvas's CSS. */
  private family = "";
  private dpr = 1;
  private centre = 0;
  /** The grid, painted once per resize and stamped under every frame. */
  private readonly grid = document.createElement("canvas");
  private t0 = performance.now();
  private raf = 0;
  private lastDraw = 0;
  /** Whether data-flower="open" has been set (see OPEN_S). */
  private announced = false;
  /** Every glyph pre-drawn once per resize; frames copy tiles out of it instead of shaping text. */
  private readonly atlas = document.createElement("canvas");
  private tileW = 1;
  private tileH = 1;
  /** Recent frame costs in ms. Their median sets the idle frame rate on slow devices. */
  private readonly costs = new Float32Array(COST_SAMPLES);
  private readonly sortedCosts = new Float32Array(COST_SAMPLES);
  private costCount = 0;
  /** Per-frame inputs to the rasteriser, reused so a frame allocates nothing. */
  private readonly open = new Float32Array(LAYERS.length);
  private readonly view: View = { cx: 0, cy: 0, scale: 1, yaw: 0, pitch: 0 };
  /** Tile shown in each cell (-1 for none), so a frame repaints only the cells that changed. */
  private shown = new Int16Array(0);
  private repaintAll = true;
  /** Device-pixel edges of the cells, so neighbouring cells meet without seams. */
  private cellX = new Int32Array(0);
  private cellY = new Int32Array(0);

  constructor(
    private readonly canvas: HTMLCanvasElement,
    /** The text column; the grid is anchored to its left edge. */
    private readonly column: HTMLElement,
  ) {
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("bloom: 2D canvas unavailable");
    this.ctx = ctx;

    const resize = new ResizeObserver(() => this.resize());
    resize.observe(canvas);
    const onVisibility = () => {
      if (document.hidden) return;
      // Back from the background: the canvas may have been dropped and the first frames run cold,
      // so repaint everything and forget the old frame costs rather than throttle on them.
      this.repaintAll = true;
      this.resetCosts();
      this.schedule();
    };
    const onRestored = () => {
      this.width = 0;
      this.resize();
    };
    const onMotion = () => this.schedule();
    document.addEventListener("visibilitychange", onVisibility);
    canvas.addEventListener("contextrestored", onRestored);
    this.reducedMotion.addEventListener("change", onMotion);
    this.cleanup.push(
      () => resize.disconnect(),
      () => document.removeEventListener("visibilitychange", onVisibility),
      () => canvas.removeEventListener("contextrestored", onRestored),
      () => this.reducedMotion.removeEventListener("change", onMotion),
    );
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    for (const fn of this.cleanup) fn();
  }

  private get still() {
    return this.reducedMotion.matches;
  }

  private resize() {
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    const fine = width < FINE_BELOW;
    // Phones are 3x screens: a 2x canvas would be upscaled and every glyph would go soft.
    const dpr = Math.min(window.devicePixelRatio || 1, fine ? 3 : 2);
    // Resizing clears the canvas and rebuilds the grid and atlas: only do it for a real change.
    if (width === this.width && height === this.height && dpr === this.dpr) return;
    this.dpr = dpr;
    this.width = width;
    this.height = height;
    this.visible = Math.min(height, window.innerHeight || height);
    this.canvas.width = this.grid.width = Math.round(this.width * this.dpr);
    this.canvas.height = this.grid.height = Math.round(this.height * this.dpr);
    // Columns line up with the characters of the text column.
    const { cw, ch } = fine ? FINE_CELL : CELL;
    const column = this.column.getBoundingClientRect();
    const left = column.left - this.canvas.getBoundingClientRect().left;
    this.centre = left + column.width / 2;
    const ox = (((left % cw) + cw) % cw) - cw;
    this.cells = {
      cols: Math.ceil((this.width - ox) / cw),
      rows: Math.ceil(this.height / ch),
      cw,
      ch,
      ox,
      oy: 0,
    };
    this.cellX = Int32Array.from({ length: this.cells.cols + 1 }, (_, c) => Math.round((ox + c * cw) * dpr));
    this.cellY = Int32Array.from({ length: this.cells.rows + 1 }, (_, r) => Math.round(r * ch * dpr));
    this.shown = new Int16Array(this.cells.cols * this.cells.rows);
    this.repaintAll = true;
    this.resetCosts();
    this.paintGrid();
    this.family = getComputedStyle(this.canvas).fontFamily;
    this.buildAtlas();
    this.lastDraw = 0;
    this.schedule();
  }

  private resetCosts() {
    this.costs.fill(0);
    this.costCount = 0;
  }

  /**
   * Median of the last 16 frame costs: one slow frame (a GC, a cold start) doesn't throttle the
   * next ten. Until 16 frames are in, the empty slots count as free, so it starts optimistic.
   */
  private frameCost() {
    const sorted = this.sortedCosts;
    sorted.set(this.costs);
    sorted.sort();
    return sorted[COST_SAMPLES >> 1]!;
  }

  private paintGrid() {
    const g = this.grid.getContext("2d");
    if (!g) return;
    const { dpr, cells } = this;
    g.clearRect(0, 0, this.grid.width, this.grid.height);
    g.fillStyle = GRID;
    for (let c = 0; c <= cells.cols; c++) g.fillRect(Math.round((cells.ox + c * cells.cw) * dpr), 0, 1, this.grid.height);
    for (let r = 0; r <= cells.rows; r++) g.fillRect(0, Math.round(r * cells.ch * dpr), this.grid.width, 1);
  }

  private schedule() {
    if (this.raf || document.hidden || !this.width) return;
    this.raf = requestAnimationFrame(this.frame);
  }

  private readonly frame = (now: number) => {
    this.raf = 0;
    const t = this.still ? SETTLED_S + 30 : (now - this.t0) / 1000;
    if (!this.announced && t >= OPEN_S) {
      this.announced = true;
      document.documentElement.dataset.flower = "open";
    }
    // Every frame while the flower opens, 15fps after, and never more than about a quarter of the
    // main thread on a slow device.
    const busy = t < SETTLED_S;
    const cost = this.frameCost();
    const gap = busy ? cost * 1.5 : Math.max(IDLE_FRAME_MS, cost * 4);
    if (this.still || now - this.lastDraw >= gap) {
      const start = performance.now();
      this.draw(t);
      this.costs[this.costCount++ % COST_SAMPLES] = Math.min(COST_CAP_MS, performance.now() - start);
      this.lastDraw = now;
    }
    if (!this.still) this.schedule();
  };

  /** Every glyph in every ink, drawn once per resize; frames only copy tiles out of it. */
  private buildAtlas() {
    const { atlas, dpr } = this;
    const tw = (this.tileW = Math.ceil(this.cells.cw * dpr));
    const th = (this.tileH = Math.ceil(this.cells.ch * dpr));
    atlas.width = ATLAS_COLUMNS * tw;
    atlas.height = Math.ceil(TILES / ATLAS_COLUMNS) * th;
    const g = atlas.getContext("2d");
    if (!g) return;
    g.clearRect(0, 0, atlas.width, atlas.height);
    g.font = `400 ${this.cells.ch * dpr}px ${this.family}`;
    g.textAlign = "center";
    g.textBaseline = "middle";
    const put = (tile: number, glyph: string, ink: string) => {
      g.fillStyle = ink;
      g.fillText(glyph, ((tile % ATLAS_COLUMNS) + 0.5) * tw, (Math.floor(tile / ATLAS_COLUMNS) + 0.5) * th + 0.5 * dpr);
    };
    INK.forEach((ink, i) => {
      for (let level = 0; level < RAMP.length; level++) put(i * RAMP.length + level, RAMP[level]!, ink);
    });
    put(HEART_TILE, "o", HEART_INK);
    put(HEART_TILE + 1, ":", HEART_INK);
    put(STAMEN_TILE, "*", STAMEN_INK);
  }

  private draw(t: number) {
    const { ctx, cells, width, visible, tileW, tileH, atlas, grid, shown, cellX, cellY, open, view } = this;
    for (let l = 0; l < open.length; l++) open[l] = easeOut(clamp01((t - OPEN_DELAY[l]!) / OPEN_DURATION[l]!));
    const rise = easeOut(clamp01(t / RISE_S));
    const breath = Math.sin(t * 0.8) * clamp01((t - SETTLED_S + 1) / 2);
    // Big, centred on the text column and on the visible screen: it sits behind the page, not beside
    // it. Narrow screens get the same view, a little wider than the screen so the petals keep their size.
    const fit = width < FINE_BELOW ? (width * 1.25) / 2.4 : Math.min((width * 0.96) / 2.4, (visible * 0.98) / 1.3);
    view.scale = fit * (0.86 + 0.14 * rise);
    view.cx = this.centre;
    view.cy = visible * 0.52 + view.scale * 0.2 + (1 - rise) * visible * 0.3;
    view.yaw = 0.5 + (this.still ? 0 : t * 0.05);
    view.pitch = 0.46;
    this.flower.raster(cells, view, open, breath);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    if (this.repaintAll) {
      ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
      ctx.drawImage(grid, 0, 0);
      shown.fill(-1);
      this.repaintAll = false;
    }

    const { kind, light, owner, depth } = this.flower;
    const { cols, rows } = cells;
    const reveal = this.still ? 1 : clamp01(t / REVEAL_S);
    for (let i = 0; i < kind.length; i++) {
      const k = kind[i]!;
      const c = i % cols;
      const r = (i / cols) | 0;
      let tile = -1;
      // Cells arrive in a dithered fade rather than all at once.
      if (k && (reveal >= 1 || hash(c, r) <= reveal)) {
        if (k === PETAL) {
          // A cell just behind the edge of a nearer petal stays dark: that gap draws each petal's outline.
          // Written out rather than as a helper so the loop allocates nothing (no closures per cell).
          const d = depth[i]! + EDGE_DEPTH;
          const o = owner[i]!;
          const behindEdge =
            (c > 0 && kind[i - 1] !== 0 && owner[i - 1] !== o && depth[i - 1]! > d) ||
            (c < cols - 1 && kind[i + 1] !== 0 && owner[i + 1] !== o && depth[i + 1]! > d) ||
            (r > 0 && kind[i - cols] !== 0 && owner[i - cols] !== o && depth[i - cols]! > d) ||
            (r < rows - 1 && kind[i + cols] !== 0 && owner[i + cols] !== o && depth[i + cols]! > d);
          if (!behindEdge) {
            const ink = Math.min(INK.length - 1, Math.floor(light[i]! * INK.length));
            const level = Math.round(light[i]! * (RAMP.length - 1) + BAYER[(r & 3) * 4 + (c & 3)]! - 0.5);
            tile = ink * RAMP.length + Math.max(0, Math.min(RAMP.length - 1, level));
          }
        } else {
          tile = k === HEART ? (light[i]! > 0.45 ? HEART_TILE : HEART_TILE + 1) : STAMEN_TILE;
        }
      }
      // Most cells show the same glyph as last frame; only the ones that changed are repainted.
      if (tile === shown[i]) continue;
      shown[i] = tile;
      const x = cellX[c]!;
      const y = cellY[r]!;
      const w = cellX[c + 1]! - x;
      const h = cellY[r + 1]! - y;
      ctx.clearRect(x, y, w, h);
      // Copy the grid back under the cell; the source must stay inside the grid canvas for older Safari.
      const gx = Math.max(0, x);
      const gy = Math.max(0, y);
      const gw = Math.min(grid.width, x + w) - gx;
      const gh = Math.min(grid.height, y + h) - gy;
      if (gw > 0 && gh > 0) ctx.drawImage(grid, gx, gy, gw, gh, gx, gy, gw, gh);
      if (tile >= 0) {
        ctx.drawImage(atlas, (tile % ATLAS_COLUMNS) * tileW, Math.floor(tile / ATLAS_COLUMNS) * tileH, tileW, tileH, x, y, w, h);
      }
    }
  }
}
