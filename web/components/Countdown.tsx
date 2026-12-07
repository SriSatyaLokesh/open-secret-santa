const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

/** Whole days from today (local) to a YYYY-MM-DD date. */
export const daysUntil = (iso: string, now = new Date()) =>
  Math.round((Date.parse(iso + "T00:00:00") - new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()) / 864e5);

/** "in 17 days", "tomorrow", "today". */
export function Countdown({ date }: { date: string }) {
  return <time dateTime={date}>{rtf.format(daysUntil(date), "day")}</time>;
}
