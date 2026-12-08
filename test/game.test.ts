import { describe, expect, it } from "vitest";
import { bodyAllowed, guessCap } from "../worker/game";

describe("guessCap", () => {
  it.each([[0, 1], [1, 1], [4, 2], [8, 4], [19, 9], [20, 10], [99, 10]])("%i -> %i", (c, n) => {
    expect(guessCap(c)).toBe(n);
  });
});

describe("bodyAllowed", () => {
  it("accepts plain text", () => expect(bodyAllowed("I drink chai")).toBe(true));
  it("rejects empty, whitespace-only and too long", () => {
    expect(bodyAllowed("")).toBe(false);
    expect(bodyAllowed("   ")).toBe(false);
    expect(bodyAllowed("a".repeat(280))).toBe(true);
    expect(bodyAllowed("a".repeat(281))).toBe(false);
  });
  it("rejects links", () => {
    expect(bodyAllowed("see https://x.com")).toBe(false);
    expect(bodyAllowed("http://x")).toBe(false);
    expect(bodyAllowed("WWW.foo")).toBe(false);
  });
  it("rejects bare domains but not ordinary dots", () => {
    for (const t of ["see amazon.in/xyz", "bit.ly/abc", "Amazon.in", "goo.gl/x", "youtu.be/x", "amzn.to/x", "x.ai", "my.store"]) expect(bodyAllowed(t), t).toBe(false);
    for (const t of ["I like Mr. Bean", "3.5 stars", "I like it. Really", "Shop.COM", "Loved the gift.In love with it", "Got it.Me too", "thanks.Co-workers loved it", "a.company", "Got it.To go", "Loved it.AI is fun", "Nice.Store was closed"]) expect(bodyAllowed(t), t).toBe(true);
  });
});
