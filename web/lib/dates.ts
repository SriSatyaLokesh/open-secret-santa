// Days as YYYY-MM-DD strings, never instants, so every viewer sees the group's day. No React here: tests load this file.
export const addDays = (date: string, n: number): string => new Date(Date.parse(`${date}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
/** Last day to send a gift that has to arrive by the exchange date. */
export const sendBy = (exchangeDate: string): string => addDays(exchangeDate, -7);
/** Today in `timeZone`, or in the browser's zone. */
export const todayIn = (timeZone?: string, now = new Date()): string => new Intl.DateTimeFormat("en-CA", { timeZone }).format(now);
/** When the reveal is planned, in ms: the automatic reveal less the grace days; in person, the reveal itself. An hour off across a clock change. */
export const plannedAt = (g: { groupType: string; revealAt: string; graceDays: number }): number =>
  Date.parse(g.revealAt) - (g.groupType === "remote" ? g.graceDays * 864e5 : 0);

export type Schedule = { groupType: "in_person" | "remote"; exchangeDate: string; revealDate: string | null; graceDays: number };

export const REFUSED = {
  past: "Pick an exchange date after today.",
  far: "Pick an exchange date within a year from today.",
  soon: "Remote gifts need time to arrive. Pick an exchange date at least 7 days away.",
  revealPast: "Pick a reveal date after today.",
  range: "Pick a reveal date within 60 days after the exchange date.",
  grace: "Pick a whole number of days from 1 to 30.",
  now: "That would reveal everyone's Santa right away. Use Reveal now on the Overview instead.",
  nowNone: "That would end the game right away. Use End the game now on the Overview instead.",
};

/** The server's date rules (parseGroup), checked before sending. Values that match the saved group `cur` are left alone, as they are there. */
export function scheduleErrors(s: Schedule, cur: Schedule | undefined, today: string): { exchangeDate?: string; revealDate?: string; graceDays?: string } {
  const { exchangeDate: ex, revealDate: rv } = s;
  const remote = s.groupType === "remote";
  const moved = ex !== cur?.exchangeDate;
  const exchangeDate = moved && (!ex || ex <= today) ? REFUSED.past
    : moved && ex > addDays(today, 366) ? REFUSED.far
    : remote && (moved || cur?.groupType !== "remote") && ex < addDays(today, 7) ? REFUSED.soon : "";
  const revealDate = !remote ? ""
    : !rv || (rv !== cur?.revealDate && rv <= today) ? REFUSED.revealPast
    : ex && (rv <= ex || rv > addDays(ex, 60)) ? REFUSED.range : "";
  const graceDays = remote && !(Number.isInteger(s.graceDays) && s.graceDays >= 1 && s.graceDays <= 30) ? REFUSED.grace : "";
  return { ...(exchangeDate && { exchangeDate }), ...(revealDate && { revealDate }), ...(graceDays && { graceDays }) };
}

/** The server's own date refusals in plain words, for what the form can't catch; "" for any other message. `none` is the "No reveal" mode. */
export const refusedDate = (message: string, none = false): string =>
  message.startsWith("exchangeDate") ? (message.includes("7 days") ? REFUSED.soon : message.includes("a year") ? REFUSED.far : REFUSED.past)
  : message.startsWith("revealDate") ? (message.includes("60 days") ? REFUSED.range : REFUSED.revealPast)
  : message.startsWith("graceDays") ? (message.includes("right away") ? (none ? REFUSED.nowNone : REFUSED.now) : REFUSED.grace)
  : "";

/** The three date fields as the API takes them; in person sends only the type. */
export const scheduleFields = (d: FormData, groupType = d.get("groupType")) =>
  groupType === "remote" ? { groupType, revealDate: String(d.get("revealDate")), graceDays: Number(d.get("graceDays")) } : { groupType };
