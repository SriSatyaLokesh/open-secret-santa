import { expect, it } from "vitest";
import { addDays, moments, revealAtUtc } from "../worker/time";

it.each([
  ["Asia/Kolkata", "2026-12-24T03:30:00.000Z"],
  ["America/New_York", "2026-12-24T14:00:00.000Z"],
  ["UTC", "2026-12-24T09:00:00.000Z"],
])("09:00 in %s", (tz, iso) => expect(revealAtUtc("2026-12-24", tz)).toBe(iso));

it("addDays crosses months and years", () => {
  expect(addDays("2026-12-24", 14)).toBe("2027-01-07");
  expect(addDays("2027-01-03", -5)).toBe("2026-12-29");
});
it("remote moments", () => expect(moments({ groupType: "remote", exchangeDate: "2026-12-24", timezone: "Asia/Kolkata", revealDate: "2027-01-05", graceDays: 14 }))
  .toEqual({ hintsAt: "2026-12-24T03:30:00.000Z", lateAt: "2026-12-19T03:30:00.000Z", revealAt: "2027-01-19T03:30:00.000Z" }));
it("remote moments across a daylight-saving change", () => expect(moments({ groupType: "remote", exchangeDate: "2027-03-10", timezone: "America/New_York", revealDate: "2027-03-13", graceDays: 1 }))
  .toEqual({ hintsAt: "2027-03-10T14:00:00.000Z", lateAt: "2027-03-05T14:00:00.000Z", revealAt: "2027-03-14T13:00:00.000Z" }));
it("in-person moments", () => expect(moments({ groupType: "in_person", exchangeDate: "2026-12-24", timezone: "Asia/Kolkata", revealDate: null, graceDays: 14 }))
  .toEqual({ hintsAt: null, lateAt: null, revealAt: "2026-12-24T03:30:00.000Z" }));
