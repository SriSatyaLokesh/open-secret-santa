import { describe, expect, it } from "vitest";
import { countedProjects, draw, projectMates, type DrawInput } from "../worker/draw";

function mulberry32(seed: number) {
  return () => {
    seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const ids = (n: number) => Array.from({ length: n }, (_, i) => `u${i}`);

function randomInput(r: () => number): DrawInput {
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const participants = ids(int(4, 100));
  const n = participants.length;
  const pick = (k: number) => [...participants].sort(() => r() - 0.5).slice(0, k);
  const projects: Record<string, string[]> = {};
  for (let p = int(0, 12); p > 0; p--) projects[`p${p}`] = pick(Math.min(n, int(2, 15)));
  const neverPair: Array<[string, string]> = [];
  for (let k = int(0, Math.floor(n / 4)); k > 0; k--) {
    const [a, b] = pick(2);
    neverPair.push([a, b]);
  }
  return { participants, projects, neverPair };
}

describe("draw", () => {
  it("satisfies all invariants on 200 random inputs", () => {
    const r = mulberry32(42);
    let oks = 0;
    for (let i = 0; i < 200; i++) {
      const input = randomInput(r);
      const res = draw(input, r);
      if (!res.ok) continue;
      oks++;
      const { pairs } = res;
      const n = input.participants.length;
      expect(pairs.map((p) => p.santa).sort()).toEqual([...input.participants].sort());
      expect(pairs.map((p) => p.giftee).sort()).toEqual([...input.participants].sort());
      const key = new Set(pairs.map((p) => `${p.santa}>${p.giftee}`));
      const never = new Set(input.neverPair.flatMap(([a, b]) => [`${a}>${b}`, `${b}>${a}`]));
      for (const { santa, giftee } of pairs) {
        expect(santa).not.toBe(giftee);
        expect(never.has(`${santa}>${giftee}`)).toBe(false);
        expect(key.has(`${giftee}>${santa}`)).toBe(false);
      }
      expect(pairs.length).toBe(n);
      expect(res.projectPairs).toBe(
        pairs.filter((p) => projectMates(p.santa, input).has(p.giftee)).length,
      );
    }
    expect(oks).toBeGreaterThanOrEqual(190);
  });

  it("n=100: u0 may only give to u1 or u2 is still drawable", () => {
    const participants = ids(100);
    const neverPair = participants.slice(3).map((u) => ["u0", u] as [string, string]);
    for (let seed = 0; seed < 10; seed++) {
      expect(draw({ participants, projects: {}, neverPair }, mulberry32(seed)).ok).toBe(true);
    }
  });

  it("n=100: u0 never-pairs with everyone is impossible", () => {
    const participants = ids(100);
    const neverPair = participants.slice(1).map((u) => ["u0", u] as [string, string]);
    expect(draw({ participants, projects: {}, neverPair }, mulberry32(1))).toEqual({ ok: false, reason: "impossible" });
  });

  it("never-pairs naming non-participants or self are ignored", () => {
    const neverPair: Array<[string, string]> = [["a", "x"], ["a", "y"], ["a", "z"], ["a", "a"], ["y", "b"]];
    const res = draw({ participants: ["a", "b", "c", "d"], projects: {}, neverPair }, mulberry32(1));
    expect(res.ok).toBe(true);
  });

  it("too_few under 4", () => {
    expect(draw({ participants: ["a", "b", "c"], projects: {}, neverPair: [] }, mulberry32(1))).toEqual({
      ok: false,
      reason: "too_few",
    });
  });

  it("impossible when a has no allowed giftee", () => {
    const input = {
      participants: ["a", "b", "c", "d"],
      projects: {},
      neverPair: [["a", "b"], ["a", "c"], ["a", "d"]] as Array<[string, string]>,
    };
    expect(draw(input, mulberry32(1))).toEqual({ ok: false, reason: "impossible" });
  });

  it("one project of 10 among 10 pairs everyone inside it", () => {
    const participants = ids(10);
    const res = draw({ participants, projects: { p: participants }, neverPair: [] }, mulberry32(7));
    expect(res.ok && res.projectPairs).toBe(10);
  });

  it("project of 3 among 8 is not counted", () => {
    const input = { participants: ids(8).map((_, i) => "abcdefgh"[i]), projects: { p: ["a", "b", "c"] }, neverPair: [] };
    expect(countedProjects(input)).toEqual([]);
    expect(projectMates("a", input).size).toBe(0);
  });

  it("same seed gives the same result", () => {
    const input = randomInput(mulberry32(5));
    expect(draw(input, mulberry32(9))).toEqual(draw(input, mulberry32(9)));
  });
});
