import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Alert } from "@/components/ui/alert";
import { fmtDate } from "../api";
import { addDays, scheduleErrors, sendBy, todayIn } from "../lib/dates";
import type { Group } from "../pages/Group";

type Type = Group["groupType"];
export const TYPE_LINE: Record<Type, [string, string]> = {
  in_person: ["In person", "Handed over on the day"],
  remote: ["Remote", "Shipped to each person"],
};
// Longer years (the native field allows 6 digits) count as no date yet.
const day = (v: string) => (v.length === 10 ? v : "");

/**
 * How gifts change hands, and the dates that follow from it. `drawn` fixes the type and exchange date, `revealed` the rest;
 * fixed dates are read-only rather than disabled, so the form still sends them. `none` is the "No reveal" mode.
 */
export function GroupType({ value, drawn = false, revealed = false, none = false }: {
  value?: Pick<Group, "groupType" | "exchangeDate" | "revealDate" | "graceDays" | "timezone">; drawn?: boolean; revealed?: boolean; none?: boolean;
}) {
  const [type, setType] = useState<Type>(value?.groupType ?? "in_person");
  const [ex, setEx] = useState(value?.exchangeDate ?? "");
  const [picked, setPicked] = useState(value?.revealDate ?? null); // null until someone chooses a reveal date
  const [grace, setGrace] = useState(String(value?.graceDays ?? 14));
  const [seen, setSeen] = useState<Record<string, boolean>>({}); // fields whose error may show

  const remote = type === "remote";
  const today = todayIn(value?.timezone);
  const rv = picked ?? (ex ? addDays(ex, 7) : "");
  const errors = scheduleErrors({ groupType: type, exchangeDate: ex, revealDate: rv, graceDays: Number(grace) }, value, today);
  // A saved date that is still allowed must not be blocked by the picker's own limit.
  const floor = (v: string, min: string, error?: string) => (v && !error && v < min ? v : min);
  const auto = rv && !errors.revealDate && !errors.graceDays ? addDays(rv, Number(grace)) : "";

  const fixed = none ? "Fixed after the game ends." : "Fixed after the reveal.";
  const see = (name: string) => setSeen((s) => ({ ...s, [name]: true }));
  const field = (name: keyof typeof errors, locked: boolean) => {
    const error = seen[name] && !locked ? errors[name] : undefined;
    return {
      error: <p id={`${name}-err`} className="err-text empty:hidden" role="alert">{error}</p>,
      props: {
        id: name, name, required: true, readOnly: locked,
        "aria-invalid": !!error, "aria-describedby": `${name}-err ${name}-help`,
        className: "aria-invalid:border-error aria-invalid:ring-1 aria-invalid:ring-error",
        onBlur: () => see(name), onInvalid: () => see(name),
        // The browser then blocks the submit, focuses the field and says the same thing.
        ref: (el: HTMLInputElement | null) => { el?.setCustomValidity(errors[name] ?? ""); },
      },
    };
  };
  const exF = field("exchangeDate", drawn), rvF = field("revealDate", revealed), grF = field("graceDays", revealed);

  return (
    <>
      <fieldset className="grid gap-1 min-w-0 border-0 p-0 m-0" aria-describedby={drawn ? "gt-help" : undefined}>
        <legend className="text-base font-semibold text-ink mb-1 p-0">How will gifts be exchanged?</legend>
        {(Object.keys(TYPE_LINE) as Type[]).map((t) => (
          <label key={t} className="flex gap-3 items-start min-h-11 py-1 cursor-pointer text-base text-ink has-disabled:cursor-not-allowed has-disabled:text-ink-2">
            <input type="radio" name="groupType" value={t} checked={t === type} disabled={drawn && t !== type} onChange={() => { setType(t); if (ex) see("exchangeDate"); }}
              className="mt-1 size-5 flex-none accent-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-offset-2" />
            <span><b className="block font-semibold">{TYPE_LINE[t][0]}</b><span className="small">{TYPE_LINE[t][1]}</span></span>
          </label>
        ))}
        {drawn && <p id="gt-help" className="small">Fixed once names are drawn.</p>}
      </fieldset>
      <div className={`grid gap-4 items-start ${remote ? "min-[560px]:grid-cols-2" : ""}`}>
        <div className="grid gap-1 min-w-0">
          <Label htmlFor="exchangeDate">Exchange date</Label>
          <Input type="date" value={ex} min={floor(ex, addDays(today, remote ? 7 : 1), errors.exchangeDate)} max={addDays(today, 366)} onChange={(e) => setEx(day(e.target.value))} {...exF.props} />
          {exF.error}
          <span id="exchangeDate-help" className="text-sm text-muted">{remote ? "Everyone opens their gift. Hints and guessing start." : none ? "The day everyone hands over their gift. The game ends at 9 am that day." : "The day everyone hands over their gift. Names are revealed at 9 am that day."}</span>
        </div>
        {remote && (
          <div className="grid gap-1 min-w-0">
            <Label htmlFor="revealDate">{none ? "Game ends" : "Reveal date"}</Label>
            <Input type="date" value={rv} min={floor(rv, addDays(ex > today ? ex : today, 1), errors.revealDate)} max={ex ? addDays(ex, 60) : undefined} onChange={(e) => setPicked(day(e.target.value))} {...rvF.props} />
            {rvF.error}
            <span id="revealDate-help" className="text-sm text-muted">{revealed ? fixed : none ? "An admin ends the game on or after this day." : "An admin approves the reveal on or after this day."}</span>
          </div>
        )}
      </div>
      {remote && (
        <div className="grid gap-1 min-w-0">
          <Label htmlFor="graceDays">{none ? "If nobody approves, end it after (days)" : "If nobody approves, reveal after (days)"}</Label>
          <Input type="number" inputMode="numeric" min={1} max={30} step={1} value={grace} onChange={(e) => setGrace(e.target.value)} {...grF.props} className={`${grF.props.className} max-w-32`} />
          {grF.error}
          <span id="graceDays-help" className="text-sm text-muted">{revealed ? fixed : "From 1 to 30."}</span>
        </div>
      )}
      {remote && !revealed && (
        <Alert variant="notice" role="status" className="grid gap-1">
          {ex && !errors.exchangeDate ? (
            <>
              <p className="text-base font-semibold text-ink">Send gifts by {fmtDate(sendBy(ex))}</p>
              {auto >= today && <p>If nobody approves, {none ? "the game ends" : "the reveal happens"} on its own on {fmtDate(auto)} at 9:00 am.</p>}
            </>
          ) : <p>Pick an exchange date at least 7 days away to see when gifts need to be sent.</p>}
        </Alert>
      )}
    </>
  );
}
