const GLYPHS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=/<>";
const running = new WeakMap<HTMLElement, number>();

/**
 * Types an element's text in from scrambled glyphs, left to right. Meant for
 * short, text-only elements set in the monospaced pixel face, where swapping
 * characters never reflows the line.
 */
export function decode(el: HTMLElement, text = el.textContent ?? "", duration = 520): void {
  cancelAnimationFrame(running.get(el) ?? 0);
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || !text.trim()) {
    el.textContent = text;
    return;
  }
  const start = performance.now();
  const step = (now: number) => {
    const p = Math.min(1, (now - start) / duration);
    let out = "";
    for (let i = 0; i < text.length; i++) {
      const ch = text[i]!;
      const settleAt = 0.25 + (0.75 * i) / text.length;
      out += p >= settleAt || ch.trim() === "" ? ch : GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
    }
    el.textContent = out;
    if (p < 1) running.set(el, requestAnimationFrame(step));
    else running.delete(el);
  };
  running.set(el, requestAnimationFrame(step));
}
