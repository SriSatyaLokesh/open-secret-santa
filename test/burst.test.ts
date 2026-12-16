import { afterEach, expect, it, vi } from "vitest";
import { burst } from "../web/lib/burst";

const from = { getBoundingClientRect: () => ({ left: 0, top: 0, width: 300, height: 200 }) } as Element;

/** A page with just enough of a browser: `up` counts canvases on it, `frame` runs the next frame. */
function page({ reduce = false, context = true } = {}) {
  const p = { up: 0, next: undefined as FrameRequestCallback | undefined, now: 1000, frame: () => { const f = p.next; p.next = undefined; f?.((p.now += 17)); } };
  const x = new Proxy({}, { get: () => () => {}, set: () => true });
  vi.stubGlobal("matchMedia", () => ({ matches: reduce }));
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("innerHeight", 800);
  vi.stubGlobal("requestAnimationFrame", (f: FrameRequestCallback) => { p.next = f; return 1; });
  vi.stubGlobal("cancelAnimationFrame", () => { p.next = undefined; });
  vi.stubGlobal("document", {
    createElement: () => ({ style: {}, clientWidth: 400, clientHeight: 800, setAttribute() {}, getContext: () => (context ? x : null), remove: () => { p.up = 0; } }),
    body: { appendChild: () => { p.up++; } },
  });
  return p;
}
afterEach(() => { vi.unstubAllGlobals(); });

it.each(["christmas", "diwali", "winter"] as const)("%s: ends by itself and takes its canvas away", (theme) => {
  const p = page();
  burst(theme, from);
  expect(p.up).toBe(1);
  let n = 0;
  while (p.next && n < 600) { p.frame(); n++; }
  expect(n).toBeGreaterThan(60);
  expect(n).toBeLessThan(600);
  expect(p.up).toBe(0);
});

it("stops at once when told to, and again harmlessly", () => {
  const p = page(), stop = burst("christmas", from);
  p.frame();
  stop(); stop();
  expect(p.next).toBeUndefined();
  expect(p.up).toBe(0);
});

it("does nothing for Hum, under reduced motion, or without a 2D context", () => {
  for (const [theme, o] of [["hum", {}], ["diwali", { reduce: true }], ["winter", { context: false }]] as const) {
    const p = page(o);
    burst(theme, from)();
    expect(p.up).toBe(0);
    expect(p.next).toBeUndefined();
  }
});
