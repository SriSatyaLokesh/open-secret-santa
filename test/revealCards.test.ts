import { expect, it } from "vitest";
import { assignEmojis, EMOJIS, sortRevealPairs, type Pair } from "../web/lib/revealCards";

const seeded = (seed: number) => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 2 ** 32;
};

it("EMOJIS holds at least 100 distinct emojis", () => {
  expect(new Set(EMOJIS).size).toBeGreaterThanOrEqual(100);
});

it("assignEmojis gives every person up to 100 a unique emoji and reuses it across roles", () => {
  const people = Array.from({ length: 100 }, (_, i) => ({ id: String(i), name: `Person ${i}` }));
  const pairs: Pair[] = people.map((santa, i) => ({ santa, giftee: people[(i + 1) % 100] }));

  const map = assignEmojis(pairs, seeded(1));

  expect(map.size).toBe(100);
  expect(new Set(map.values()).size).toBe(100);
  for (const p of pairs) {
    expect(map.get(p.santa.id)).toBeDefined();
    expect(map.get(p.giftee.id)).toBeDefined();
  }
  expect(map.get(pairs[0].giftee.id)).toBe(map.get(pairs[1].santa.id));
});

it("assignEmojis separates duplicate names by id", () => {
  const p1 = { id: "1", name: "Priya" };
  const p2 = { id: "2", name: "Priya" };
  const map = assignEmojis([
    { santa: p1, giftee: p2 },
    { santa: p2, giftee: p1 },
  ], seeded(2));

  expect(map.get("1")).toBeDefined();
  expect(map.get("2")).toBeDefined();
  expect(map.get("1")).not.toBe(map.get("2"));
});

it("assignEmojis changes with rng", () => {
  const pairs: Pair[] = [
    { santa: { id: "a", name: "Arjun" }, giftee: { id: "b", name: "Bina" } },
    { santa: { id: "b", name: "Bina" }, giftee: { id: "c", name: "Chetan" } },
    { santa: { id: "c", name: "Chetan" }, giftee: { id: "a", name: "Arjun" } },
  ];

  const first = [...assignEmojis(pairs, seeded(1)).entries()];
  const second = [...assignEmojis(pairs, seeded(99)).entries()];

  expect(first).not.toEqual(second);
});

it("sortRevealPairs sorts alphabetically by giftee name with id tie-breaker and preserves guesses", () => {
  const p2: Pair = { santa: { id: "s1", name: "S1" }, giftee: { id: "2", name: "Priya" }, guesses: 3 };
  const arjun: Pair = { santa: { id: "s2", name: "S2" }, giftee: { id: "3", name: "Arjun" }, guesses: null };
  const p1: Pair = { santa: { id: "s3", name: "S3" }, giftee: { id: "1", name: "Priya" }, guesses: 1 };
  const input = [p2, arjun, p1];

  const sorted = sortRevealPairs(input);

  expect(sorted).toEqual([arjun, p1, p2]);
  expect(sorted).not.toBe(input);
  expect(input).toEqual([p2, arjun, p1]);
  expect(sorted.map((p) => p.guesses)).toEqual([null, 1, 3]);
});
