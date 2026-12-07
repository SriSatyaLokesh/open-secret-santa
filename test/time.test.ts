import { expect, it } from "vitest";
import { revealAtUtc } from "../worker/time";

it.each([
  ["Asia/Kolkata", "2026-12-24T03:30:00.000Z"],
  ["America/New_York", "2026-12-24T14:00:00.000Z"],
  ["UTC", "2026-12-24T09:00:00.000Z"],
])("09:00 in %s", (tz, iso) => expect(revealAtUtc("2026-12-24", tz)).toBe(iso));
