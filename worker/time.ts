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
