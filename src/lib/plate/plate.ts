import { FRAG, VERT } from "./shader";
import { scenes, type Scene, type SceneKey } from "./scenes";

export type Framing = "arch" | "round" | "full";

const FRAMING_INDEX: Record<Framing, number> = { arch: 0, round: 1, full: 2 };
const INTRO_MS = 2600;
const MIX_MS = 1100;
const LENS_CSS_PX = 64;
const ARCH_ASPECT = 0.74;
/** Frame interval while nothing is changing: the drift is slow, 30fps is plenty. */
const IDLE_FRAME_MS = 31;
/** A moment that reads well when time is frozen for reduced motion. */
const STILL_TIME = 37;

type Uniforms = Record<string, number[]>;

function rgb(hex: string): number[] {
  const n = Number.parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

function pack(s: Scene): Uniforms {
  return {
    skyTop: rgb(s.sky.top),
    skyMid: rgb(s.sky.mid),
    skyLow: rgb(s.sky.low),
    sunColor: rgb(s.sun.color),
    sun: [s.sun.x, s.sun.y, s.sun.r],
    ridgeNear: rgb(s.ridges.near),
    ridgeFar: rgb(s.ridges.far),
    rim: rgb(s.ridges.rim),
    ridge: [s.ridges.count, s.ridges.base, s.ridges.spread, s.ridges.amp],
    shape: [s.ridges.freq, s.ridges.ridged, s.ridges.mesa, s.ridges.seed],
    seaColor: rgb(s.sea?.color ?? "#000000"),
    sea: [s.sea?.level ?? 2, s.sea?.shimmer ?? 0],
    air: [s.air.clouds, s.air.wind, s.air.stars, s.air.embers],
  };
}

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error("plate: createShader failed");
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    throw new Error(`plate: ${gl.getShaderInfoLog(shader) ?? "shader compile failed"}`);
  }
  return shader;
}

/**
 * Owns one WebGL2 canvas. Renders only while something moves, at 30fps when
 * idle, and not at all when off screen, in a hidden tab, or (with reduced
 * motion) between input events.
 */
export class Plate {
  private readonly canvas: HTMLCanvasElement;
  private readonly gl: WebGL2RenderingContext;
  private readonly reduced: boolean;
  private program: WebGLProgram | null = null;
  private readonly locations = new Map<string, WebGLUniformLocation | null>();

  private current: SceneKey;
  private next: SceneKey | null = null;
  private queued: SceneKey | null = null;
  private mixStart = 0;
  private mix = 0;

  private framing: Framing;
  private dpr = 1;
  private dot = 2;
  private width = 1;
  private height = 1;
  private frame = [0, 0, 1, 1];

  private readonly pointer = { x: 0, y: 0, tx: 0, ty: 0, inside: false };
  private lens = 0;

  private readonly t0 = performance.now();
  private intro = 0;
  private raf = 0;
  private prev = 0;
  private lastDraw = 0;
  private onScreen = true;
  private readonly cleanup: (() => void)[] = [];

  static create(canvas: HTMLCanvasElement, scene: SceneKey, framing: Framing): Plate | null {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "low-power",
    });
    if (!gl) return null;
    try {
      return new Plate(canvas, gl, scene, framing);
    } catch (error) {
      console.error(error);
      return null;
    }
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, scene: SceneKey, framing: Framing) {
    this.canvas = canvas;
    this.gl = gl;
    this.current = scene;
    this.framing = framing;
    this.reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (this.reduced) this.intro = 1;
    this.init();
    this.observe();
  }

  setScene(key: SceneKey): void {
    if (key === (this.queued ?? this.next ?? this.current)) return;
    if (this.reduced) {
      this.current = key;
      this.upload("uA", this.current);
      this.schedule();
      return;
    }
    if (this.next) {
      this.queued = key;
      return;
    }
    this.startMix(key);
  }

  setFraming(framing: Framing): void {
    this.framing = framing;
    this.layoutFrame();
    this.schedule();
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    for (const fn of this.cleanup) fn();
  }

  private init(): void {
    const { gl } = this;
    const program = gl.createProgram();
    gl.attachShader(program, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(program, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(`plate: ${gl.getProgramInfoLog(program) ?? "link failed"}`);
    }
    this.program = program;
    this.locations.clear();
    gl.useProgram(program);
    this.upload("uA", this.current);
    if (this.next) this.upload("uB", this.next);
  }

  private location(name: string): WebGLUniformLocation | null {
    if (!this.locations.has(name)) {
      this.locations.set(name, this.gl.getUniformLocation(this.program!, name));
    }
    return this.locations.get(name) ?? null;
  }

  private upload(slot: "uA" | "uB", key: SceneKey): void {
    const { gl } = this;
    for (const [field, value] of Object.entries(pack(scenes[key]))) {
      const loc = this.location(`${slot}.${field}`);
      if (value.length === 2) gl.uniform2fv(loc, value);
      else if (value.length === 3) gl.uniform3fv(loc, value);
      else gl.uniform4fv(loc, value);
    }
  }

  private startMix(key: SceneKey): void {
    this.next = key;
    this.mix = 0;
    this.mixStart = performance.now();
    this.upload("uB", key);
    this.schedule();
  }

  private observe(): void {
    const { canvas } = this;
    const stage = canvas.parentElement ?? canvas;

    const resize = new ResizeObserver(([entry]) => {
      if (!entry) return;
      this.resize(entry.contentRect.width, entry.contentRect.height);
    });
    resize.observe(stage);

    const visibility = new IntersectionObserver(([entry]) => {
      this.onScreen = entry?.isIntersecting ?? true;
      if (this.onScreen) this.schedule();
      else this.cancel();
    });
    visibility.observe(canvas);

    const onVisibility = () => (document.hidden ? this.cancel() : this.schedule());
    document.addEventListener("visibilitychange", onVisibility);

    const onMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      const scale = this.dpr / this.dot;
      this.pointer.tx = (e.clientX - rect.left) * scale;
      this.pointer.ty = (e.clientY - rect.top) * scale;
      if (!this.pointer.inside || this.reduced) {
        this.pointer.x = this.pointer.tx;
        this.pointer.y = this.pointer.ty;
      }
      this.pointer.inside = true;
      if (this.reduced) this.lens = this.lensRadius();
      this.schedule();
    };
    const onLeave = () => {
      this.pointer.inside = false;
      if (this.reduced) this.lens = 0;
      this.schedule();
    };
    canvas.addEventListener("pointermove", onMove);
    canvas.addEventListener("pointerdown", onMove);
    canvas.addEventListener("pointerleave", onLeave);
    canvas.addEventListener("pointercancel", onLeave);

    const onLost = (e: Event) => {
      e.preventDefault();
      this.cancel();
      this.program = null;
    };
    const onRestored = () => {
      this.init();
      this.schedule();
    };
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onRestored);

    this.cleanup.push(
      () => resize.disconnect(),
      () => visibility.disconnect(),
      () => document.removeEventListener("visibilitychange", onVisibility),
      () => canvas.removeEventListener("pointermove", onMove),
      () => canvas.removeEventListener("pointerdown", onMove),
      () => canvas.removeEventListener("pointerleave", onLeave),
      () => canvas.removeEventListener("pointercancel", onLeave),
      () => canvas.removeEventListener("webglcontextlost", onLost),
      () => canvas.removeEventListener("webglcontextrestored", onRestored),
    );
  }

  private resize(cssWidth: number, cssHeight: number): void {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    // One dot is 3 device pixels on dense screens, 2 otherwise.
    this.dot = this.dpr >= 2 ? 3 : 2;
    this.width = Math.max(1, Math.floor((cssWidth * this.dpr) / this.dot));
    this.height = Math.max(1, Math.floor((cssHeight * this.dpr) / this.dot));
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    // Size the element to an exact multiple of the dot so every dot is the same size.
    this.canvas.style.width = `${(this.width * this.dot) / this.dpr}px`;
    this.canvas.style.height = `${(this.height * this.dot) / this.dpr}px`;
    this.layoutFrame();
    this.schedule();
  }

  private layoutFrame(): void {
    const w = this.width;
    const h = this.height;
    if (this.framing === "full") {
      this.frame = [0, 0, w, h];
    } else if (this.framing === "round") {
      const side = Math.min(w, h);
      this.frame = [Math.round((w - side) / 2), Math.round((h - side) / 2), side, side];
    } else {
      const fw = Math.min(w, h * ARCH_ASPECT);
      const fh = Math.min(h, fw / ARCH_ASPECT);
      this.frame = [Math.round((w - fw) / 2), Math.round(h - fh), Math.round(fw), Math.round(fh)];
    }
  }

  private lensRadius(): number {
    return (LENS_CSS_PX * this.dpr) / this.dot;
  }

  private schedule(): void {
    if (this.raf || !this.onScreen || document.hidden || !this.program) return;
    this.raf = requestAnimationFrame(this.tick);
  }

  private cancel(): void {
    cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  /** Advances every animated value; returns true while any of them is still moving. */
  private step(now: number, dt: number): boolean {
    let moving = false;

    if (this.intro < 1) {
      this.intro = Math.min(1, (now - this.t0) / INTRO_MS);
      moving = true;
    }

    if (this.next) {
      this.mix = Math.min(1, (now - this.mixStart) / MIX_MS);
      if (this.mix >= 1) {
        this.current = this.next;
        this.next = null;
        this.mix = 0;
        this.upload("uA", this.current);
        const queued = this.queued;
        this.queued = null;
        if (queued && queued !== this.current) this.startMix(queued);
      }
      moving = true;
    }

    if (!this.reduced) {
      const target = this.pointer.inside ? this.lensRadius() : 0;
      this.lens += (target - this.lens) * Math.min(1, dt * 9);
      if (Math.abs(target - this.lens) < 0.5) this.lens = target;
      const ease = Math.min(1, dt * 14);
      this.pointer.x += (this.pointer.tx - this.pointer.x) * ease;
      this.pointer.y += (this.pointer.ty - this.pointer.y) * ease;
      if (this.lens !== target || Math.hypot(this.pointer.tx - this.pointer.x, this.pointer.ty - this.pointer.y) > 0.5) {
        moving = true;
      }
    }

    return moving;
  }

  private readonly tick = (now: number): void => {
    this.raf = 0;
    const dt = this.prev ? Math.min(0.1, (now - this.prev) / 1000) : 1 / 60;
    this.prev = now;
    const moving = this.step(now, dt);

    if (!this.reduced && !moving && now - this.lastDraw < IDLE_FRAME_MS) {
      this.schedule();
      return;
    }
    this.draw(now);
    this.lastDraw = now;
    if (!this.reduced || moving) this.schedule();
  };

  private draw(now: number): void {
    const { gl } = this;
    if (!this.program) return;
    const t = this.reduced ? STILL_TIME : STILL_TIME + (now - this.t0) / 1000;
    gl.viewport(0, 0, this.width, this.height);
    gl.uniform2f(this.location("uRes"), this.width, this.height);
    gl.uniform4fv(this.location("uFrame"), this.frame);
    gl.uniform1i(this.location("uFraming"), FRAMING_INDEX[this.framing]);
    gl.uniform1f(this.location("uTime"), t);
    gl.uniform1f(this.location("uIntro"), this.intro);
    gl.uniform1f(this.location("uMix"), this.next ? Math.max(this.mix, 1e-4) : 0);
    gl.uniform2f(this.location("uPointer"), this.pointer.x, this.pointer.y);
    gl.uniform1f(this.location("uLens"), this.lens);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
