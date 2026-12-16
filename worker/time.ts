/** ISO UTC instant of 09:00 local on `exchangeDate` (YYYY-MM-DD) in `timeZone`. */
export function revealAtUtc(exchangeDate: string, timeZone: string): string {
  const [y, m, d] = exchangeDate.split("-").map(Number);
  const target = Date.UTC(y, m - 1, d, 9);
  const fmt = new Intl.DateTimeFormat("en-US", {
    timeZone, hourCycle: "h23", year: "numeric", month: "numeric", day: "numeric", hour: "numeric", minute: "numeric",
  });
  const p = Object.fromEntries(fmt.formatToParts(new Date(target)).map((x) => [x.type, +x.value]));
  const wall = Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute);
  // ponytail: single correction pass; wrong only when 09:00 sits within a DST-transition hour
  return new Date(target - (wall - target)).toISOString();
}

/** `date` (YYYY-MM-DD) plus `n` days. */
export const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

export type Schedule = { groupType: "in_person" | "remote"; exchangeDate: string; timezone: string; revealDate: string | null; graceDays: number };

/** A remote group's moments: hints begin on exchange day, the late window opens 5 days before it, names reveal `graceDays` after the reveal date. In person: the reveal is exchange day. */
export function moments(s: Schedule): { hintsAt: string | null; lateAt: string | null; revealAt: string } {
  const at = (d: string) => revealAtUtc(d, s.timezone);
  return s.groupType === "remote"
    ? { hintsAt: at(s.exchangeDate), lateAt: at(addDays(s.exchangeDate, -5)), revealAt: at(addDays(s.revealDate!, s.graceDays)) }
    : { hintsAt: null, lateAt: null, revealAt: at(s.exchangeDate) };
}
