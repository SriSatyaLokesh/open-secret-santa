import { describe, expect, it } from "vitest";
import { festoon } from "../web/lib/festoon";

const WIDTHS = [320, 768, 1920];
// one per swag: the bow's knot, the lamp's flame, the hanging flake
const SWAG = { christmas: /<rect x="-7"/g, diwali: /class="fl"/g, winter: /class="sp"/g };

describe.each(["christmas", "diwali", "winter"] as const)("festoon %s", (theme) => {
  it.each(WIDTHS)("draws clean, repeatable markup at %ipx", (width) => {
    const a = festoon(theme, width);
    expect(a.top).not.toBe("");
    expect(a.edge).not.toBe("");
    expect(JSON.stringify(a)).not.toMatch(/NaN|undefined|Infinity|null/);
    expect(festoon(theme, width)).toEqual(a);
  });

  it("hangs more swags on a wider header", () => {
    const counts = WIDTHS.map((w) => festoon(theme, w).top.match(SWAG[theme])?.length ?? 0);
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(counts[2]).toBeGreaterThan(counts[0]);
  });

  it("keeps the same flakes when the header is resized", () => {
    const narrow = festoon(theme, 320).snow;
    expect(festoon(theme, 1920).snow.slice(0, narrow.length)).toEqual(narrow);
  });

  it("snows only in winter, at most 46 flakes", () => {
    for (const w of WIDTHS) {
      const n = festoon(theme, w).snow.length;
      expect(n).toBeLessThanOrEqual(46);
      if (theme === "winter") expect(n).toBeGreaterThan(0);
      else expect(n).toBe(0);
    }
  });
});
