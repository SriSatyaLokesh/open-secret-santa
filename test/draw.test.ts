import { describe, expect, it } from "vitest";
import { circles, countedProjects, draw, projectMates, type DrawInput } from "../worker/draw";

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
  const teams: Record<string, string> = {};
  for (const u of participants) { const t = ["Data", "Backend", "Frontend", ""][int(0, 3)]; if (t) teams[u] = t; }
  return { participants, projects, neverPair, teams };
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

describe("teams", () => {
  const span = (a: number, b: number) => ids(b).slice(a);
  const team = (name: string, who: string[]) => Object.fromEntries(who.map((u) => [u, name]));
  const sizes = (u: string, input: DrawInput) => circles(u, input).map((s) => s.size);

  it("a circle counts from 5 people in the draw; a smaller one is empty", () => {
    const base = { participants: ids(12), neverPair: [], projects: { p: span(0, 8) } };
    expect(sizes("u0", { ...base, teams: team("Data", span(0, 5)) })).toEqual([4, 7, 4]);
    expect(sizes("u0", { ...base, teams: team("Data", [...span(0, 4), "u10"]) })).toEqual([0, 7, 4]); // overlap of 4
    expect(sizes("u0", { ...base, teams: team("Data", span(0, 4)) })).toEqual([0, 7, 0]);
    expect(sizes("u0", { ...base, teams: team("Data", [...span(0, 4), "gone"]) })).toEqual([0, 7, 0]); // not in the draw
    expect(sizes("u0", base)).toEqual([0, 7, 0]);
  });

  it("two overlaps under 5 don't add up to a counted one", () => {
    const input = { participants: ids(12), neverPair: [], projects: { p: ["u0", "u1", "u2", "u6", "u7"], q: ["u0", "u3", "u4", "u8", "u9"] }, teams: team("Data", span(0, 5)) };
    expect(sizes("u0", input)).toEqual([0, 8, 4]);
  });

  it("team names match ignoring case", () => {
    expect(sizes("u0", { participants: ids(6), neverPair: [], projects: {}, teams: { ...team("Data", span(0, 3)), ...team("data", span(3, 5)) } })).toEqual([0, 0, 4]);
  });

  /** Share of `santas` whose giftee is in `want`, over 50 seeds. */
  const share = (input: DrawInput, santas: string[], want: (s: string) => string[]) => {
    let hit = 0;
    for (let seed = 0; seed < 50; seed++) {
      const r = draw(input, mulberry32(seed));
      if (!r.ok) throw new Error(r.reason);
      hit += r.pairs.filter((p) => santas.includes(p.santa) && want(p.santa).includes(p.giftee)).length;
    }
    return hit / (50 * santas.length);
  };

  it("same project and team comes before the rest of the project", () => {
    const [a, b] = [span(0, 5), span(5, 10)];
    const input = { participants: ids(10), neverPair: [], projects: { p: ids(10) }, teams: { ...team("Data", a), ...team("Backend", b) } };
    expect(share(input, ids(10), (s) => (a.includes(s) ? a : b))).toBeGreaterThan(0.7); // 4 in 9 by chance
  });

  it("project comes before team, and team before anyone", () => {
    const [project, mates] = [span(0, 10), [...span(0, 4), ...span(10, 20)]]; // an overlap of 4, so it doesn't count
    const input = { participants: ids(30), neverPair: [], projects: { p: project }, teams: team("Data", mates) };
    expect(share(input, span(0, 4), () => project)).toBeGreaterThan(0.7);
    expect(share(input, span(10, 20), () => mates)).toBeGreaterThan(0.7);
  });

  it("never-pair beats team", () => {
    const input = { participants: ids(10), projects: {}, teams: team("Data", ids(5)), neverPair: [["u0", "u1"]] as Array<[string, string]> };
    for (let seed = 0; seed < 50; seed++) {
      const r = draw(input, mulberry32(seed));
      expect(r.ok).toBe(true);
      expect(r.ok && r.pairs.some((p) => (p.santa === "u0" && p.giftee === "u1") || (p.santa === "u1" && p.giftee === "u0"))).toBe(false);
    }
  });

  it("falls back to projects only when the team preferences use up the steps", () => {
    const participants = ids(45);
    const teams = Object.fromEntries(participants.map((u, i) => [u, `T${Math.floor(i / 9)}`]));
    const r = mulberry32(5);
    const neverPair: Array<[string, string]> = [];
    for (const u of participants) {
      const mates = participants.filter((x) => teams[x] === teams[u] && x !== u);
      for (let k = 0; k < 8; k++) neverPair.push([u, mates[Math.floor(r() * mates.length)]]);
    }
    const input = { participants, projects: {}, neverPair, teams };
    const tight = { attempts: 3, maxSteps: 48 };
    const res = draw(input, mulberry32(1), tight);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.pairs.map((p) => p.santa).sort()).toEqual([...participants].sort());
    expect(res.pairs.map((p) => p.giftee).sort()).toEqual([...participants].sort());
    const bad = new Set(neverPair.flatMap(([a, b]) => [`${a}>${b}`, `${b}>${a}`]));
    for (const p of res.pairs) { expect(p.santa).not.toBe(p.giftee); expect(bad.has(`${p.santa}>${p.giftee}`)).toBe(false); }
  });

  it("still reports impossible with teams when nothing is valid", () => {
    const participants = ids(6);
    const neverPair = participants.slice(1).map((u) => ["u0", u] as [string, string]);
    expect(draw({ participants, projects: {}, teams: team("Data", participants), neverPair }, mulberry32(1))).toEqual({ ok: false, reason: "impossible" });
  });
});
