import { expect, it } from "vitest";
import { linkHost } from "../web/lib/utils";
import { addDays, plannedAt, REFUSED, scheduleErrors, sendBy, todayIn } from "../web/lib/dates";

it("sendBy is a week before the exchange date", () => expect(sendBy("2027-01-03")).toBe("2026-12-27"));
it("addDays crosses months and years", () => expect(addDays("2026-12-24", 60)).toBe("2027-02-22"));
it("the planned reveal is the grace days before the automatic one, or the reveal itself in person", () => {
  const g = { revealAt: "2027-02-13T03:30:00.000Z", graceDays: 14 };
  expect(plannedAt({ ...g, groupType: "remote" })).toBe(Date.parse("2027-01-30T03:30:00.000Z"));
  expect(plannedAt({ ...g, groupType: "in_person" })).toBe(Date.parse(g.revealAt));
});
it("today depends on the time zone", () => {
  const now = new Date("2026-12-16T20:00:00Z");
  expect([todayIn("Asia/Kolkata", now), todayIn("America/New_York", now)]).toEqual(["2026-12-17", "2026-12-16"]);
});

it("a link's host is the site it opens, or empty if it doesn't parse", () => {
  expect(["https://shop.example/mug?x=1", "https://shop.example@other.example", "https://["].map(linkHost)).toEqual(["shop.example", "other.example", ""]);
});

const today = "2027-01-02";
const remote = { groupType: "remote" as const, exchangeDate: "2027-01-22", revealDate: "2027-01-30", graceDays: 14 };
const errs = (s: object, cur?: typeof remote) => scheduleErrors({ ...remote, ...s }, cur, today);

it("accepts the edges of each range", () => {
  expect(errs({ exchangeDate: "2027-01-09", revealDate: "2027-01-10", graceDays: 1 })).toEqual({});
  expect(errs({ exchangeDate: "2027-01-09", revealDate: "2027-03-10", graceDays: 30 })).toEqual({});
});
it("says why a date is refused", () => {
  expect(errs({ exchangeDate: "" }).exchangeDate).toBe(REFUSED.past);
  expect(errs({ exchangeDate: "2027-01-08", revealDate: "2027-01-15" })).toEqual({ exchangeDate: REFUSED.soon });
  expect(errs({ exchangeDate: "2028-01-04" }).exchangeDate).toBe(REFUSED.far);
  expect(errs({ revealDate: "2027-01-22" })).toEqual({ revealDate: REFUSED.range });
  expect(errs({ revealDate: "2027-03-24" })).toEqual({ revealDate: REFUSED.range });
  expect(errs({ graceDays: 31 })).toEqual({ graceDays: REFUSED.grace });
  expect(errs({ graceDays: 1.5 })).toEqual({ graceDays: REFUSED.grace });
});
it("in person only checks the exchange date", () => expect(errs({ groupType: "in_person", exchangeDate: "2027-01-03", revealDate: null, graceDays: 0 })).toEqual({}));
it("leaves saved dates alone, so other settings can still be changed", () => {
  const past = { ...remote, exchangeDate: "2026-12-20", revealDate: "2026-12-30" };
  expect(errs(past, past)).toEqual({});
  expect(errs({ ...past, revealDate: "2027-01-01" }, past)).toEqual({ revealDate: REFUSED.revealPast });
  expect(scheduleErrors({ ...past, exchangeDate: "2027-01-05", revealDate: "2027-01-12" }, { ...past, groupType: "in_person", exchangeDate: "2027-01-05" }, today)).toEqual({ exchangeDate: REFUSED.soon });
});
