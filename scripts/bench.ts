/**
 * Runtime benchmark for the built site: one headless Chrome instance, scenarios run one after another.
 *
 *   pnpm bench                                   # build, then benchmark dist/
 *   node scripts/bench.ts --baseline https://…   # also measure another site in the same instance
 *   node scripts/bench.ts --only phone           # just the scenarios whose name contains "phone"
 *
 * Run it on a quiet machine: every timing here is wall-clock, so other load inflates all of it.
 *
 * dist/ is served with brotli, as Cloudflare Pages would. Chrome comes from CHROME_PATH or Playwright's
 * browser cache. Numbers are Chrome's, with mobile as CPU-throttled emulation; real iOS WebKit differs.
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { extname, join, normalize } from "node:path";
import { brotliCompressSync } from "node:zlib";
import { chromium, type Browser } from "playwright-core";

const DIST = join(import.meta.dirname, "..", "dist");
/** The first seconds after load, where most of the work happens; everything after that is the page at rest. */
const INTRO_MS = 4500;
const IDLE_MS = 6000;
/** Then the tab goes to the background (hidden and frozen, as browsers do) and comes back. */
const AWAY_MS = 10000;
const BACK_MS = 4000;

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css",
  ".js": "text/javascript",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
  ".png": "image/png",
  ".woff2": "font/woff2",
  ".xml": "application/xml",
  ".pdf": "application/pdf",
  ".txt": "text/plain",
};
const COMPRESSIBLE: Record<string, true> = { ".html": true, ".css": true, ".js": true, ".svg": true, ".xml": true, ".txt": true };

function serve(): Promise<{ url: string; close: () => void }> {
  const cache = new Map<string, Buffer>();
  const server = createServer((req, res) => {
    const path = normalize(decodeURIComponent(new URL(req.url ?? "/", "http://x").pathname));
    let file = join(DIST, path);
    if (!file.startsWith(DIST)) return void res.writeHead(403).end();
    if (existsSync(file) && statSync(file).isDirectory()) file = join(file, "index.html");
    if (!existsSync(file)) return void res.writeHead(404).end();
    const ext = extname(file);
    let body: Buffer = readFileSync(file);
    const headers: Record<string, string> = { "content-type": TYPES[ext] ?? "application/octet-stream" };
    if (COMPRESSIBLE[ext] && /\bbr\b/.test(String(req.headers["accept-encoding"]))) {
      body = cache.get(file) ?? cache.set(file, brotliCompressSync(body)).get(file)!;
      headers["content-encoding"] = "br";
    }
    res.writeHead(200, headers).end(body);
  });
  const { promise, resolve } = Promise.withResolvers<{ url: string; close: () => void }>();
  server.listen(0, "127.0.0.1", () => {
    const { port } = server.address() as AddressInfo;
    resolve({ url: `http://127.0.0.1:${port}/`, close: () => server.close() });
  });
  return promise;
}

function findChrome(): string {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH;
  const cache = join(homedir(), process.platform === "darwin" ? "Library/Caches/ms-playwright" : ".cache/ms-playwright");
  const builds = existsSync(cache) ? readdirSync(cache).filter((d) => /^chromium-\d+$/.test(d)).sort().reverse() : [];
  for (const build of builds) {
    for (const rel of [
      "chrome-mac-arm64/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing",
      "chrome-mac/Chromium.app/Contents/MacOS/Chromium",
      "chrome-linux64/chrome",
      "chrome-linux/chrome",
    ]) {
      const path = join(cache, build, rel);
      if (existsSync(path)) return path;
    }
  }
  throw new Error("No Chrome found: set CHROME_PATH");
}

interface Scenario {
  name: string;
  url: string;
  viewport: { width: number; height: number };
  dpr: number;
  mobile: boolean;
  cpu: number;
  reducedMotion?: boolean;
}

interface FrameStats {
  fps: number;
  p95: number;
  /** Share of frames that took longer than two vsyncs. */
  janky: number;
}

function frameStats(times: number[], from: number, to: number): FrameStats {
  const t = times.filter((x) => x >= from && x < to);
  const gaps = t.slice(1).map((x, i) => x - t[i]!).sort((a, b) => a - b);
  if (!gaps.length) return { fps: 0, p95: 0, janky: 0 };
  return {
    fps: gaps.length / ((t.at(-1)! - t[0]!) / 1000),
    p95: gaps[Math.floor(gaps.length * 0.95)]!,
    janky: gaps.filter((g) => g > 33.4).length / gaps.length,
  };
}

async function measure(browser: Browser, s: Scenario) {
  const context = await browser.newContext({
    viewport: s.viewport,
    deviceScaleFactor: s.dpr,
    isMobile: s.mobile,
    hasTouch: s.mobile,
    reducedMotion: s.reducedMotion ? "reduce" : "no-preference",
  });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send("Performance.enable");
  if (s.cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: s.cpu });

  // Collected in the page from navigation start: every animation frame, long tasks, paint and layout shift.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, unknown> & { __frames: number[]; __long: number[][]; __cls: number };
    w.__frames = [];
    w.__long = [];
    w.__cls = 0;
    const tick = (t: number) => {
      w.__frames.push(t);
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
    const observe = (type: string, fn: (e: PerformanceEntry) => void) =>
      new PerformanceObserver((list) => list.getEntries().forEach(fn)).observe({ type, buffered: true });
    observe("longtask", (e) => w.__long.push([e.startTime, e.duration]));
    observe("largest-contentful-paint", (e) => (w.__lcp = e.startTime));
    observe("paint", (e) => e.name === "first-contentful-paint" && (w.__fcp = e.startTime));
    observe("layout-shift", (e) => {
      const shift = e as PerformanceEntry & { value: number; hadRecentInput: boolean };
      if (!shift.hadRecentInput) w.__cls += shift.value;
    });
  });

  const bytes: Record<string, number> = {};
  let requests = 0;
  page.on("requestfinished", async (request) => {
    const sizes = await request.sizes().catch(() => null);
    if (!sizes) return;
    requests++;
    const type = request.resourceType();
    bytes[type] = (bytes[type] ?? 0) + sizes.responseBodySize + sizes.responseHeadersSize;
  });

  const metrics = async () => {
    const m = new Map((await cdp.send("Performance.getMetrics")).metrics.map((x) => [x.name, x.value]));
    return { task: m.get("TaskDuration") ?? 0, script: m.get("ScriptDuration") ?? 0, heap: m.get("JSHeapUsedSize") ?? 0 };
  };
  const pageNow = () => page.evaluate(() => performance.now());

  await page.goto(s.url, { waitUntil: "load" });
  await page.waitForTimeout(Math.max(0, INTRO_MS - (await pageNow())));
  const start = await metrics();
  const idleFrom = await pageNow();
  await page.waitForTimeout(IDLE_MS);
  const end = await metrics();
  const idleTo = await pageNow();

  // Away and back. Headless never hides a tab by itself, so visibility is faked in the page and the
  // page is frozen through CDP, which stops its timers and frames the way a background tab's are.
  const setHidden = (hidden: boolean) =>
    page.evaluate((hidden) => {
      Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => (hidden ? "hidden" : "visible") });
      document.dispatchEvent(new Event("visibilitychange"));
    }, hidden);
  await setHidden(true);
  await cdp.send("Page.setWebLifecycleState", { state: "frozen" });
  await new Promise((resolve) => setTimeout(resolve, AWAY_MS));
  await cdp.send("Page.setWebLifecycleState", { state: "active" });
  await setHidden(false);
  const backStart = await metrics();
  const backFrom = await pageNow();
  await page.waitForTimeout(BACK_MS);
  const backEnd = await metrics();
  const backTo = await pageNow();

  const r = await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    return { frames: w.__frames as number[], long: w.__long as number[][], lcp: w.__lcp as number, fcp: w.__fcp as number, cls: w.__cls as number };
  });
  await context.close();

  const wall = (idleTo - idleFrom) / 1000;
  const backWall = (backTo - backFrom) / 1000;
  const firstFive = r.long.filter(([t]) => t! < 5000);
  return {
    name: s.name,
    fcp: r.fcp,
    lcp: r.lcp,
    cls: r.cls,
    /** Total blocking time over the first five seconds, the window the intro plays in. */
    tbt: firstFive.reduce((sum, [, d]) => sum + Math.max(0, d! - 50), 0),
    longTasks: r.long.length,
    intro: frameStats(r.frames, 0, INTRO_MS),
    idle: frameStats(r.frames, idleFrom, idleTo),
    busy: (end.task - start.task) / wall,
    script: ((end.script - start.script) / wall) * 1000,
    back: frameStats(r.frames, backFrom, backTo),
    backBusy: (backEnd.task - backStart.task) / backWall,
    backLong: r.long.filter(([t]) => t! >= backFrom).length,
    heap: end.heap / 2 ** 20,
    heapBack: backEnd.heap / 2 ** 20,
    requests,
    kb: Object.fromEntries(Object.entries(bytes).map(([k, v]) => [k, v / 1024])),
  };
}

const kb = (n = 0) => `${n.toFixed(0)}`;
const ms = (n?: number) => (n == null ? "–" : `${n.toFixed(0)}`);

const flag = (name: string) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const baseline = flag("--baseline");
const only = flag("--only");
const server = await serve();
const desktop = { viewport: { width: 1440, height: 900 }, dpr: 2, mobile: false, cpu: 1 };
// A mid-range phone: iPhone-sized viewport at 3x, CPU slowed 4x.
const phone = { viewport: { width: 390, height: 844 }, dpr: 3, mobile: true, cpu: 4 };
const scenarios: Scenario[] = [
  { name: "desktop", url: server.url, ...desktop },
  { name: "phone (4x CPU)", url: server.url, ...phone },
  { name: "phone, reduced motion", url: server.url, ...phone, reducedMotion: true },
  ...(baseline
    ? [
        { name: `baseline desktop`, url: baseline, ...desktop },
        { name: `baseline phone`, url: baseline, ...phone },
      ]
    : []),
].filter((s) => !only || s.name.includes(only));

const browser = await chromium.launch({ executablePath: findChrome(), headless: true });
const results = [];
try {
  for (const s of scenarios) results.push(await measure(browser, s));
} finally {
  await browser.close();
  server.close();
}

console.log(`\nIntro: the first ${INTRO_MS / 1000}s after load. Idle: the ${IDLE_MS / 1000}s after.`);
console.log(`Back: the ${BACK_MS / 1000}s after the tab returns from ${AWAY_MS / 1000}s hidden and frozen.\n`);
console.log("| scenario | FCP ms | LCP ms | CLS | TBT ms | intro fps / p95 ms | idle fps / p95 ms | idle main thread | idle JS ms/s |");
console.log("| --- | --- | --- | --- | --- | --- | --- | --- | --- |");
for (const r of results) {
  console.log(
    `| ${r.name} | ${ms(r.fcp)} | ${ms(r.lcp)} | ${r.cls.toFixed(3)} | ${ms(r.tbt)} | ${r.intro.fps.toFixed(0)} / ${r.intro.p95.toFixed(0)} | ${r.idle.fps.toFixed(0)} / ${r.idle.p95.toFixed(0)} | ${(r.busy * 100).toFixed(1)}% | ${r.script.toFixed(1)} |`,
  );
}
console.log("\n| scenario | back fps / p95 ms | back main thread | long tasks after return | heap MB idle → back |");
console.log("| --- | --- | --- | --- | --- |");
for (const r of results) {
  console.log(`| ${r.name} | ${r.back.fps.toFixed(0)} / ${r.back.p95.toFixed(0)} | ${(r.backBusy * 100).toFixed(1)}% | ${r.backLong} | ${r.heap.toFixed(1)} → ${r.heapBack.toFixed(1)} |`);
}
console.log("\n| scenario | requests | document KB | script KB | stylesheet KB | font KB | image KB | total KB |");
console.log("| --- | --- | --- | --- | --- | --- | --- | --- |");
for (const r of results) {
  const total = Object.values(r.kb).reduce((a, b) => a + b, 0);
  console.log(`| ${r.name} | ${r.requests} | ${kb(r.kb.document)} | ${kb(r.kb.script)} | ${kb(r.kb.stylesheet)} | ${kb(r.kb.font)} | ${kb(r.kb.image)} | ${kb(total)} |`);
}
