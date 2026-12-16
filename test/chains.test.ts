import { expect, it } from "vitest";
import { chains, type Pair } from "../web/lib/chains";

const pair = (a: string, b: string): Pair => ({ santa: { id: a, name: a }, giftee: { id: b, name: b } });
const ids = (c: { people: { id: string }[] }) => c.people.map((p) => p.id).join("");
/** Every link goes from its own person to the next one; only a loop's last link goes back to the first. */
const joined = (c: ReturnType<typeof chains>[number]) =>
  c.links.every((l, i) => l.santa.id === c.people[i].id && l.giftee.id === c.people[(i + 1) % c.people.length].id);

it("one loop", () => {
  const out = chains([pair("C", "A"), pair("A", "B"), pair("B", "C")]);
  expect(out).toHaveLength(1);
  expect(out[0].closed).toBe(true);
  expect(out[0].people).toHaveLength(3);
  expect(out[0].links).toHaveLength(3);
  expect(joined(out[0])).toBe(true);
});

it("two loops, the larger first", () => {
  const out = chains([pair("A", "B"), pair("P", "Q"), pair("B", "C"), pair("R", "S"), pair("C", "A"), pair("S", "P"), pair("Q", "R")]);
  expect(out.map((c) => [c.people.length, c.closed, joined(c)])).toEqual([[4, true, true], [3, true, true]]);
});

it("same names stay separate", () => {
  const p1 = { id: "1", name: "Priya" }, p2 = { id: "2", name: "Priya" }, m = { id: "3", name: "Meera" };
  const [c] = chains([{ santa: p1, giftee: p2 }, { santa: p2, giftee: m }, { santa: m, giftee: p1 }]);
  expect(c.people).toEqual([p1, p2, m]);
});

it("a broken chain is open, whatever the input order", () => {
  for (const pairs of [[pair("A", "B"), pair("B", "C")], [pair("B", "C"), pair("A", "B")]]) {
    const out = chains(pairs);
    expect(out).toHaveLength(1);
    expect(out[0].closed).toBe(false);
    expect(ids(out[0])).toBe("ABC");
    expect(out[0].links).toHaveLength(2);
    expect(joined(out[0])).toBe(true);
  }
});

it("empty", () => expect(chains([])).toEqual([]));
