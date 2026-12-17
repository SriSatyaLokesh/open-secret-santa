import { useEffect, useState, type FormEvent } from "react";
import { api, ApiError, range, said, type Poll } from "../../api";
import { GroupType } from "../../components/GroupType";
import { RevealMode } from "../../components/RevealMode";
import { ThemePicker } from "../../components/ThemePicker";
import { refusedDate, scheduleFields } from "../../lib/dates";
import { SELECT } from "../../lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { TabProps } from "../Group";

// Engines without supportedValuesOf still get the group's zone and the browser's.
const ZONES: string[] = Intl.supportedValuesOf?.("timeZone") ?? [Intl.DateTimeFormat().resolvedOptions().timeZone];

export function Settings({ group, reload }: TabProps) {
  const [msg, setMsg] = useState<[string, boolean]>(["", false]);
  const [live, setLive] = useState<{ groupType?: string; revealMode?: string; timezone?: string }>({}); // unsaved choices other fields depend on
  const [busy, setBusy] = useState(false);
  const drawn = group.drawState !== "open", revealed = group.drawState === "revealed";
  const none = (live.revealMode ?? group.revealMode) === "none";
  const remote = (live.groupType ?? group.groupType) === "remote";
  // Chrome lists legacy names (Asia/Calcutta); keep the stored one selectable.
  const zones = ZONES.includes(group.timezone) ? ZONES : [group.timezone, ...ZONES].sort();
  const change = (e: FormEvent<HTMLFormElement>) => {
    if (msg[0]) setMsg(["", false]);
    const { name, value } = e.target as HTMLInputElement;
    if (name === "groupType" || name === "revealMode" || name === "timezone") setLive((l) => ({ ...l, [name]: value }));
  };
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (busy) return;
    const d = new FormData(e.currentTarget);
    // Re-read the group, then forget the choices that were saved; anything picked meanwhile stays.
    const refresh = async () => { await reload(); setLive((l) => (l === live ? {} : l)); };
    setBusy(true);
    try {
      const all = {
        name: String(d.get("name")).trim(), budgetMin: Number(d.get("budgetMin")), budgetMax: Number(d.get("budgetMax")),
        houseRules: String(d.get("houseRules")), exchangeDate: String(d.get("exchangeDate")), ...scheduleFields(d), timezone: drawn ? group.timezone : String(d.get("timezone")), gameOn: d.get("gameOn") === "on", openCards: d.get("openCards") === "on", revealMode: String(d.get("revealMode") ?? group.revealMode), theme: String(d.get("theme") ?? group.theme),
      };
      // Only what changed: resending the rest from a stale tab would undo another admin's save.
      await api("PATCH", `/api/groups/${group.id}`, Object.fromEntries(Object.entries(all).filter(([k, v]) => v !== group[k as keyof typeof group])));
      await refresh();
      setMsg(["Settings saved.", true]);
    } catch (err) {
      // A stale tab: another admin drew, or the group was revealed, since this page loaded. Re-read so the fields lock.
      if (err instanceof ApiError && err.code === "group_locked") {
        await refresh();
        setMsg([drawn ? `${err.message}.` : "Names have been drawn, so the date, time zone and reveal mode are now fixed.", false]);
      } else setMsg([err instanceof ApiError && err.code === "conflict" ? err.message : err instanceof ApiError && err.code === "invalid_input" ? refusedDate(err.message, none) || `Check the settings: ${err.message}.` : "We couldn't save. Your changes are still here.", false]);
    }
    setBusy(false);
  };
  return (
    <div className="grid gap-4 d:max-w-[640px]">
      <h1>Group settings</h1>
      <form className="grid gap-4" onSubmit={save} onChange={change}>
        <div className="grid gap-1 min-w-0"><Label htmlFor="s-name">Group name</Label><Input id="s-name" name="name" required maxLength={60} defaultValue={group.name} /></div>
        {/* Keyed so an applied poll result replaces what's shown. */}
        <div className="grid grid-cols-2 gap-3" key={`${group.budgetMin}-${group.budgetMax}`}>
          <div className="grid gap-1 min-w-0"><Label htmlFor="s-min">Budget from (₹)</Label><Input id="s-min" name="budgetMin" type="number" inputMode="numeric" required min={1} max={10_000_000} step={1} defaultValue={group.budgetMin} /></div>
          <div className="grid gap-1 min-w-0"><Label htmlFor="s-max">Budget up to (₹)</Label><Input id="s-max" name="budgetMax" type="number" inputMode="numeric" required min={1} max={10_000_000} step={1} defaultValue={group.budgetMax} /></div>
        </div>
        <div className="grid gap-1 min-w-0"><Label htmlFor="s-rules">House rules</Label><Textarea id="s-rules" name="houseRules" maxLength={1000} defaultValue={group.houseRules} /></div>
        <GroupType key={`${group.groupType}-${group.exchangeDate}-${group.revealDate}-${group.graceDays}-${group.drawState}`} value={{ ...group, timezone: live.timezone ?? group.timezone }}
          drawn={drawn} revealed={revealed} none={none} />
        <div className="grid gap-1 min-w-0">
          <Label htmlFor="s-tz">Time zone</Label>
          <select key={`${group.timezone}-${drawn}`} id="s-tz" name="timezone" className={SELECT} disabled={drawn} aria-describedby={drawn ? "s-date-help" : remote ? undefined : "s-tz-help"} defaultValue={group.timezone}>
            {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
          </select>
        </div>
        {drawn ? <p id="s-date-help" className="small -mt-2">The {remote ? "exchange date" : "date"} and time zone are fixed once names are drawn.</p>
          : !remote && <p id="s-tz-help" className="small -mt-2">{none ? "The game ends at 9:00 am on the exchange date in this time zone." : "Names are revealed at 9:00 am on the exchange date in this time zone."}</p>}
        <label className="sw"><span className="sw__t">Hint &amp; Guess<small>Anonymous hints and guessing between each Santa and giftee.</small></span>
          <input type="checkbox" role="switch" name="gameOn" defaultChecked={group.gameOn} /></label>
        <label className="sw"><span className="sw__t">Open all cards to the group<small>Everyone sees everyone's wishlist, about me, allergies, country, address and phone number, whatever each person chose. Addresses and phone numbers already saved show right away, so tell your group first. Turn it off to go back to their own choices.</small></span>
          <input type="checkbox" role="switch" name="openCards" defaultChecked={group.openCards} /></label>
        <RevealMode key={`${group.revealMode}-${drawn}`} value={group.revealMode} drawn={drawn} />
        <ThemePicker key={group.theme} value={group.theme} />
        <p className={msg[1] ? "text-sm text-mint-deep" : "err-text"} role="status">{msg[0]}</p>
        <Button variant="secondary" className="justify-self-start" type="submit" aria-disabled={busy}>{busy ? "Saving…" : "Save settings"}</Button>
      </form>
      {!drawn && <BudgetPoll group={group} reload={reload} />}
    </div>
  );
}

const DEFAULT_ROWS = [["200", "300"], ["400", "500"], ["800", "1000"]];

/** Anonymous budget poll: the admin sees totals only and applies one option as the budget. */
function BudgetPoll({ group, reload }: TabProps) {
  const url = `/api/groups/${group.id}/poll`;
  const [poll, setPoll] = useState<Poll | null>(null);
  const [rows, setRows] = useState(DEFAULT_ROWS);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<[string, boolean]>(["", false]);
  const load = () => api<Poll>("GET", url).then(setPoll, () => setMsg(["We couldn't load the budget poll.", false]));
  useEffect(() => { load(); }, [url]);
  const focus = (id: string) => requestAnimationFrame(() => document.getElementById(id)?.focus());
  const run = async (method: string, path: string, body: unknown, ok: string) => {
    setBusy(true);
    setMsg(["", false]);
    try {
      await api(method, url + path, body);
      setMsg([ok, true]);
      if (path === "/apply") await reload();
    } catch (e) {
      setMsg([e instanceof ApiError && e.code === "invalid_input" && method === "PUT" ? "Each option needs whole rupees from 1 to 10,000,000, with the first amount no more than the second." : said(e), false]);
      if (e instanceof ApiError && e.code === "group_locked") reload();
    }
    await load();
    setBusy(false);
    focus("poll-h"); // the pressed button is gone, or was disabled while busy
  };
  const set = (i: number, j: number, v: string) => setRows(rows.map((r, k) => (k === i ? (j ? [r[0], v] : [v, r[1]]) : r)));
  const start = (e: FormEvent) => { e.preventDefault(); run("PUT", "", { options: rows.map((r) => r.map(Number)) }, "Poll started. Members can vote on their card."); };
  if (!poll) return msg[0] ? <p className="err-text mt-4" role="alert">{msg[0]}</p> : null;
  const opts = poll.options;
  return (
    <section className="grid gap-3 border-t border-rule pt-4 mt-4" aria-labelledby="poll-h">
      <h2 id="poll-h" tabIndex={-1}>{opts ? "Budget poll" : "Ask the group about the budget"}</h2>
      <p className="small">Votes are anonymous. You see totals only, never who picked what.</p>
      {opts ? (
        <>
          <ul className="rows">
            {opts.map((o, i) => (
              <li key={i} className="row">
                <span className="flex flex-wrap items-baseline gap-x-3"><span className="font-semibold tabular-nums">{range(o)}</span>
                  <span className="small tabular-nums">{poll.counts?.[i] ?? 0} {poll.counts?.[i] === 1 ? "vote" : "votes"}</span></span>
                <Button variant="secondary" size="sm" type="button" disabled={busy} aria-label={`Use this budget: ${range(o)}`}
                  onClick={() => run("POST", "/apply", { choice: i }, `Budget set to ${range(o)}. The poll has ended.`)}>Use this budget</Button>
              </li>
            ))}
          </ul>
          <p className="tabular-nums">{poll.voted} voted</p>
          <Button variant="secondary" size="sm" className="justify-self-start" type="button" disabled={busy}
            onClick={() => run("DELETE", "", undefined, "Poll stopped. The budget is unchanged.")}>Stop poll</Button>
        </>
      ) : (
        <form className="grid gap-3" onSubmit={start}>
          {rows.map(([a, b], i) => (
            <fieldset key={i} className="grid grid-cols-[1fr_1fr_auto] gap-3 items-end min-w-0">
              <legend className="sr-only">Option {i + 1}</legend>
              <div className="grid gap-1 min-w-0"><Label htmlFor={`p-min-${i}`}>From (₹)</Label>
                <Input id={`p-min-${i}`} type="number" inputMode="numeric" required min={1} max={10_000_000} step={1} value={a} onChange={(e) => set(i, 0, e.target.value)} /></div>
              <div className="grid gap-1 min-w-0"><Label htmlFor={`p-max-${i}`}>Up to (₹)</Label>
                <Input id={`p-max-${i}`} type="number" inputMode="numeric" required min={1} max={10_000_000} step={1} value={b} onChange={(e) => set(i, 1, e.target.value)} /></div>
              <Button variant="ghost" size="sm" className="min-h-[52px]" type="button" disabled={rows.length <= 2} aria-label={`Remove option ${i + 1}`}
                onClick={() => { setRows(rows.filter((_, k) => k !== i)); focus("poll-add"); }}>Remove</Button>
            </fieldset>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button id="poll-add" variant="secondary" size="sm" type="button" disabled={rows.length >= 4}
              onClick={() => { setRows([...rows, ["", ""]]); focus(`p-min-${rows.length}`); }}>Add an option</Button>
            <Button type="submit" size="sm" disabled={busy}>Start poll</Button>
          </div>
        </form>
      )}
      <p className="text-sm text-mint-deep min-h-[1.4em]" role="status">{msg[1] ? msg[0] : ""}</p>
      {!msg[1] && msg[0] && <p className="err-text" role="alert">{msg[0]}</p>}
    </section>
  );
}
