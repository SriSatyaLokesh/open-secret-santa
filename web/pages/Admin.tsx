import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, ApiError, capMessage, loadTrouble, fmtDate, range, said, type Me, type Poll } from "../api";
import { GiftTag } from "../components/GiftTag";
import { Alert } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { RevealMode } from "../components/RevealMode";
import { ThemePicker } from "../components/ThemePicker";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import type { TabProps } from "./Group";

type Named = { id: string; name: string };
// Counts and two name lists. Nothing here pairs a Santa with a giftee, and nothing below derives it.
type Board = { joined: number; sittingOut: number; opened: number; sent: number; received: number; confirmed: number; overdue: number; notOpened: Named[]; needsBackup: Named[] };
type Report = { messageId: string; body: string; createdAt: string };

const DRAW_ERR: Record<string, string> = {
  too_few: "At least 4 people need to be playing. Share the code and check back.",
  draw_impossible: "No fair draw exists with the current never-pair choices. Ask people to loosen one, or let one person sit out. No names were drawn.",
  group_locked: "Someone has already opened their match, so the draw can't run again.",
};

export function Admin({ group, reload }: TabProps) {
  const gid = group.id;
  const [board, setBoard] = useState<Board | null>(null);
  const [reports, setReports] = useState<(Report & { closed?: boolean })[]>([]);
  const [failed, setFailed] = useState<unknown>(false);
  const [confirm, setConfirm] = useState(""); // "draw", "reveal" or "hide:<messageId>"
  const [copied, setCopied] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState({ at: "", msg: "" });
  const load = () => {
    setFailed(false);
    Promise.all([api<Board>("GET", `/api/groups/${gid}/board`), api<Report[]>("GET", `/api/groups/${gid}/admin/reports`)])
      .then(([b, r]) => { setBoard(b); setReports(r); }, (e) => setFailed(e));
  };
  useEffect(load, [gid, group.drawState]);

  const act = async (path: string, done: () => void) => {
    setBusy(true);
    setError({ at: "", msg: "" });
    try { await api("POST", `/api/groups/${gid}/${path}`); setConfirm(""); done(); }
    catch (e) {
      setError({ at: path, msg: (e instanceof ApiError && DRAW_ERR[e.code]) || "That didn't go through. Try again." });
      if (e instanceof ApiError && e.code === "group_locked") { setConfirm(""); reload(); load(); }
    }
    setBusy(false);
  };
  const mod = (r: Report, what: "hide" | "close-thread") =>
    api("POST", `/api/groups/${gid}/admin/messages/${r.messageId}/${what}`).then(
      () => {
        setReports((rs) => (what === "hide" ? rs.filter((x) => x.messageId !== r.messageId) : rs.map((x) => (x.messageId === r.messageId ? { ...x, closed: true } : x))));
        // The hidden row and its buttons are gone; land on the section heading.
        if (what === "hide") requestAnimationFrame(() => document.getElementById("rp-h")?.focus());
      },
      () => {
        setError({ at: "reports", msg: "That didn't go through. Try again." });
        // The confirm box is gone; return to the row's Hide button, or the heading if the row went meanwhile.
        if (what === "hide") requestAnimationFrame(() => (document.getElementById(`hide-${r.messageId}`) ?? document.getElementById("rp-h"))?.focus());
      },
    );

  if (failed)
    return (
      <Alert variant="error" role="alert" className="d:max-w-[62ch]">
        <h1 className="text-xl max-w-none">We couldn't load the board</h1>
        <p className="muted">{loadTrouble(failed)}</p>
        <Button type="button" onClick={load}>Try again</Button>
      </Alert>
    );
  if (!board)
    return (
      <div className="grid gap-4" aria-busy="true" role="status">
        <span className="sr-only">Loading the board…</span>
        <Skeleton className="h-9 w-3/5" /><Skeleton className="h-[140px] rounded-card" /><Skeleton className="h-[90px]" /><Skeleton className="h-[140px]" />
      </div>
    );

  const drawn = group.drawState !== "open";
  // The group prop can lag the server (opening a match locks the draw); the board's count is fresher.
  const locked = group.drawState === "locked" || (group.drawState === "drawn" && board.opened > 0);
  const playing = board.joined - board.sittingOut;
  // Close to the swap the server drops the names but keeps the count; a shortfall means the names are hidden.
  const waiting = playing - board.opened;
  const hidden = waiting > board.notOpened.length;
  const n = group.certificate?.participants ?? playing;
  // People can still join after the draw, until the 48h window before the reveal (spec 5.3).
  const invite = !drawn || (group.drawState !== "revealed" && Date.now() < Date.parse(group.revealAt) - 48 * 36e5);
  const confirmBox = (text: string, yes: string, onYes: () => void, primary: boolean, back: string) => (
    <div className="confirm" role="group" aria-label="Confirm">
      <p>{text}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant={primary ? "default" : "secondary"} type="button" disabled={busy} onClick={onYes} autoFocus>{yes}</Button>
        <Button variant="secondary" type="button" onClick={() => { setConfirm(""); requestAnimationFrame(() => document.getElementById(back)?.focus()); }}>Not yet</Button>
      </div>
    </div>
  );
  // The button that started the draw is gone afterwards; focus the certificate once it has rendered.
  const runDraw = () => act("draw", async () => { await reload(); requestAnimationFrame(() => document.getElementById("cert")?.focus()); });
  const errNote = (at: string) => error.at === at && <p className="err-text" role="alert">{error.msg}</p>;
  const copy = () =>
    navigator.clipboard.writeText(`${location.origin}/join/${group.code}`).then(
      () => setCopied("Copied. Paste it anywhere."),
      () => setCopied(`Couldn't copy. The link is ${location.origin}/join/${group.code}`),
    );
  const redraw = group.drawState === "drawn" && !locked && (
    <section className="grid gap-2 span-all">
      {confirm === "draw" ? confirmBox("Run the draw again? Everyone gets a new match. Nobody has opened theirs yet, so nothing is lost.", "Yes, draw again", runDraw, false, "redraw-btn") : (
        <>
          <p className="small">Nobody has opened their match yet, so you can still run the draw again. Opening your own match locks the draw.</p>
          <Button id="redraw-btn" variant="secondary" size="sm" className="justify-self-start" type="button" onClick={() => setConfirm("draw")}>Run draw again</Button>
        </>
      )}
      {errNote("draw")}
    </section>
  );

  return (
    <div className="boardv">
      <div className="grid gap-1 span-all">
        <h1 className="[overflow-wrap:anywhere]">{group.name}</h1>
        <p className="muted">{drawn ? `Exchange on ${fmtDate(group.exchangeDate)}` : "Not drawn yet."}</p>
        {invite && (
          <>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 mt-1">
              <p>Invite code <strong className="font-outlier tracking-wider">{group.code}</strong></p>
              <Button variant="secondary" size="sm" type="button" onClick={copy}>Copy invite link</Button>
            </div>
            <p className="text-sm text-mint-deep min-h-[1.4em] [overflow-wrap:anywhere]" role="status">{copied}</p>
          </>
        )}
      </div>

      {!drawn ? (
        <GiftTag className="span-all max-w-[34rem]" aria-labelledby="dr-h">
          <h2 id="dr-h" className="text-xl">Run the draw</h2>
          <dl className="stats stats--3">
            <div className="stat"><dt>Joined</dt><dd>{board.joined}</dd></div>
            <div className="stat"><dt>Sitting out</dt><dd>{board.sittingOut}</dd></div>
            <div className="stat"><dt>Playing</dt><dd>{playing}</dd></div>
          </dl>
          {playing < 4 ? <p>You need at least 4 people playing. Share the code <strong className="font-outlier">{group.code}</strong> and check back.</p>
            : confirm === "draw" ? confirmBox(`Draw names for ${playing} people? You won't see who got whom. You can run it again until someone opens their match.`, "Yes, run the draw", runDraw, true, "draw-btn")
            : <p>You play too, so the draw stays hidden from you as well.</p>}
          {confirm !== "draw" && <Button id="draw-btn" className="justify-self-start" type="button" disabled={playing < 4} onClick={() => setConfirm("draw")}>Run draw</Button>}
          {errNote("draw")}
        </GiftTag>
      ) : (
        <GiftTag id="cert" tabIndex={-1} variant="coral" className="span-all max-w-[34rem]" role="status">
          <strong className="text-xl font-semibold tabular-nums">{n} people, {n} Santas, verified</strong>
          <span className="text-ink-2 text-sm">Everyone gives one gift and gets one. You can't see who drew whom, and neither can we.</span>
        </GiftTag>
      )}
      {redraw}
      {locked && <p className="small span-all">The draw is locked: {board.opened} {board.opened === 1 ? "person has" : "people have"} opened their match.</p>}

      <Settings group={group} reload={reload} />

      {drawn && (
        <section className="grid gap-3 span-all" aria-labelledby="sb-h">
          <h2 id="sb-h">Board</h2>
          <dl className="stats">
            {([["Opened", board.opened], ["Sent", board.sent], ["Received", board.received], ["Confirmed", board.confirmed], ["Overdue", board.overdue]] as const).map(([l, v]) => (
              <div key={l} className={`stat ${l === "Overdue" && v ? "stat--warn" : ""}`}><dt>{l}</dt><dd>{v}</dd></div>
            ))}
          </dl>
          <div className="bar" role="img" aria-label={`${board.confirmed} of ${playing} gifts confirmed`}><i style={{ width: `${playing ? (board.confirmed / playing) * 100 : 0}%` }} /></div>
          <p className="small tabular-nums">{board.confirmed} of {playing} gifts confirmed</p>
        </section>
      )}


      {drawn && (
        <section className="grid gap-2 content-start" aria-labelledby="no-h">
          <h2 id="no-h">Not opened yet</h2>
          {hidden ? (
            <>
              <p className="font-semibold">{waiting} {waiting === 1 ? "person hasn't" : "people haven't"} opened their match.</p>
              <p className="small">{Date.now() >= Date.parse(group.revealAt) - 48 * 36e5 ? "Names are hidden close to the swap so nobody can work out a Santa." : "Names show only while 3 or more people are still to open."}</p>
            </>
          ) : <p className="small">A nudge never says who they drew.</p>}
          {hidden ? null : board.notOpened.length ? (
            <ul className="rows">
              {board.notOpened.map((m) => (
                <li key={m.id} className="row"><span className="font-semibold [overflow-wrap:anywhere]">{m.name}</span>
                  <Button variant="secondary" size="sm" asChild>
                    <a target="_blank" rel="noopener noreferrer" aria-label={`Nudge on WhatsApp: ${m.name}`}
                      href={`https://wa.me/?text=${encodeURIComponent(`Hi ${m.name}, a quick reminder to check in on our Secret Santa group ${group.name} when you get a minute: ${location.origin}/g/${gid}`)}`}>
                      Nudge on WhatsApp
                    </a>
                  </Button></li>
              ))}
            </ul>
          ) : <p className="muted">Everyone has opened their match.</p>}
        </section>
      )}

      {drawn && (
        <section className="grid gap-2 content-start" aria-labelledby="bk-h">
          <h2 id="bk-h">Needs a backup gift</h2>
          <p className="small">These people may not get a gift in time. Only they are named.</p>
          {board.needsBackup.length ? (
            <ul className="rows">{board.needsBackup.map((m) => <li key={m.id} className="row"><span className="font-semibold [overflow-wrap:anywhere]">{m.name} needs a backup gift</span></li>)}</ul>
          ) : <p className="muted">No one needs a backup right now.</p>}
        </section>
      )}

      {drawn && (
        <section className="grid gap-2 content-start span-all" aria-labelledby="rp-h">
          <h2 id="rp-h" tabIndex={-1}>Reported messages</h2>
          <p className="small">Text only. You never see who wrote it.</p>
          {reports.length ? (
            <ul className="rows d:max-w-[640px]">
              {reports.map((r) => (
                <li key={r.messageId} className="row">
                  <p className="basis-full [overflow-wrap:anywhere]">“{r.body}”</p>
                  <span className="small tabular-nums">Reported {new Date(r.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
                  {confirm === `hide:${r.messageId}` ? (
                    <div className="basis-full">{confirmBox("Hide this message? It's removed from the thread for both of them, and this can't be undone.", "Yes, hide it", () => { setConfirm(""); mod(r, "hide"); }, false, `hide-${r.messageId}`)}</div>
                  ) : (
                    <span className="flex flex-wrap gap-2">
                      <Button id={`hide-${r.messageId}`} variant="secondary" size="sm" type="button" onClick={() => setConfirm(`hide:${r.messageId}`)}>Hide</Button>
                      {r.closed ? <Badge>Thread closed</Badge>
                        : <Button variant="secondary" size="sm" type="button" onClick={() => mod(r, "close-thread")}>Close thread</Button>}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          ) : <p className="muted">Nothing reported.</p>}
          {errNote("reports")}
        </section>
      )}


      {(group.drawState === "drawn" || group.drawState === "locked") && (
        <section className="grid gap-2 span-all">
          <h2>Reveal</h2>
          {confirm === "reveal"
            ? confirmBox("Reveal everyone's Santa now? This ends the game early and can't be undone. You'll find out your own Santa too.", "Yes, reveal now", () => act("reveal", reload), false, "reveal-btn")
            : (
              <>
                <p className="small">Reveal happens on its own at 9:00 am on {fmtDate(group.exchangeDate)}, {group.timezone.replace(/_/g, " ")} time.</p>
                <Button id="reveal-btn" variant="secondary" className="justify-self-start" type="button" onClick={() => setConfirm("reveal")}>Reveal now</Button>
              </>
            )}
          {errNote("reveal")}
        </section>
      )}
      {group.drawState === "revealed" && <p className="small span-all" role="status">Revealed. Everyone can see their Santa now.</p>}

      <Admins group={group} reload={reload} />
    </div>
  );
}

// Native select in the Input look (no select component in components/ui).
export const SELECT = "w-full min-w-0 min-h-[52px] rounded-input border border-input bg-card pl-3 pr-2 py-3 text-base leading-[1.4] font-medium text-ink disabled:cursor-not-allowed disabled:text-ink-2";
// Engines without supportedValuesOf still get the group's zone and the browser's.
const ZONES: string[] = Intl.supportedValuesOf?.("timeZone") ?? [Intl.DateTimeFormat().resolvedOptions().timeZone];

function Settings({ group, reload }: TabProps) {
  const [msg, setMsg] = useState<[string, boolean]>(["", false]);
  const drawn = group.drawState !== "open";
  // Chrome lists legacy names (Asia/Calcutta); keep the stored one selectable.
  const zones = ZONES.includes(group.timezone) ? ZONES : [group.timezone, ...ZONES].sort();
  const clear = () => msg[0] && setMsg(["", false]);
  const save = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    try {
      await api("PATCH", `/api/groups/${group.id}`, {
        name: String(d.get("name")).trim(), budgetMin: Number(d.get("budgetMin")), budgetMax: Number(d.get("budgetMax")),
        houseRules: String(d.get("houseRules")), exchangeDate: drawn ? group.exchangeDate : String(d.get("exchangeDate")), timezone: drawn ? group.timezone : String(d.get("timezone")), gameOn: d.get("gameOn") === "on", revealMode: String(d.get("revealMode") ?? group.revealMode), theme: String(d.get("theme") ?? group.theme),
      });
      setMsg(["Settings saved.", true]);
      reload();
    } catch (err) {
      // A stale tab: another admin drew since this page loaded. Re-read so the date and zone lock.
      if (err instanceof ApiError && err.code === "group_locked") { reload(); setMsg(["Names have been drawn, so the date, time zone and reveal mode are now fixed.", false]); return; }
      setMsg([err instanceof ApiError && err.code === "invalid_input" ? `Check the settings: ${err.message}.` : "We couldn't save. Your changes are still here.", false]);
    }
  };
  return (
    <details className="fold span-all" open={!drawn}>
      <summary>Group settings</summary>
      <form className="grid gap-4 d:max-w-[640px]" onSubmit={save} onChange={clear}>
        <div className="grid gap-1 min-w-0"><Label htmlFor="s-name">Group name</Label><Input id="s-name" name="name" required maxLength={60} defaultValue={group.name} /></div>
        {/* Keyed so an applied poll result replaces what's shown. */}
        <div className="grid grid-cols-2 gap-3" key={`${group.budgetMin}-${group.budgetMax}`}>
          <div className="grid gap-1 min-w-0"><Label htmlFor="s-min">Budget from (₹)</Label><Input id="s-min" name="budgetMin" type="number" inputMode="numeric" required min={1} step={1} defaultValue={group.budgetMin} /></div>
          <div className="grid gap-1 min-w-0"><Label htmlFor="s-max">Budget up to (₹)</Label><Input id="s-max" name="budgetMax" type="number" inputMode="numeric" required min={1} step={1} defaultValue={group.budgetMax} /></div>
        </div>
        <div className="grid gap-1 min-w-0"><Label htmlFor="s-rules">House rules</Label><Textarea id="s-rules" name="houseRules" maxLength={1000} defaultValue={group.houseRules} /></div>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="grid gap-1 min-w-0"><Label htmlFor="s-date">Exchange date</Label><Input key={String(drawn)} id="s-date" name="exchangeDate" type="date" required readOnly={drawn} aria-describedby={drawn ? "s-date-help" : undefined} defaultValue={group.exchangeDate} /></div>
          <div className="grid gap-1 min-w-0">
            <Label htmlFor="s-tz">Time zone</Label>
            <select key={String(drawn)} id="s-tz" name="timezone" className={SELECT} disabled={drawn} aria-describedby={drawn ? "s-date-help" : "s-tz-help"} defaultValue={group.timezone}>
              {zones.map((z) => <option key={z} value={z}>{z.replace(/_/g, " ")}</option>)}
            </select>
          </div>
        </div>
        {drawn ? <p id="s-date-help" className="small -mt-2">The date and time zone are fixed once names are drawn.</p>
          : <p id="s-tz-help" className="small -mt-2">Names are revealed at 9:00 am on the exchange date in this time zone.</p>}
        <Label className="flex gap-3 items-start min-h-11 cursor-pointer text-base text-ink">
          <Checkbox name="gameOn" defaultChecked={group.gameOn} onCheckedChange={clear} />
          <span><b className="block font-semibold">Hint &amp; Guess</b><span className="small">Anonymous hints and guessing between each Santa and giftee.</span></span>
        </Label>
        <RevealMode key={`${group.revealMode}-${drawn}`} value={group.revealMode} drawn={drawn} />
        <ThemePicker key={group.theme} value={group.theme} />
        <p className={msg[1] ? "text-sm text-mint-deep" : "err-text"} role="status">{msg[0]}</p>
        <Button variant="secondary" className="justify-self-start" type="submit">Save settings</Button>
      </form>
      {!drawn && <BudgetPoll group={group} reload={reload} />}
    </details>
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
      setMsg([e instanceof ApiError && e.code === "invalid_input" && method === "PUT" ? "Each option needs whole rupees above 0, with the first amount no more than the second." : said(e), false]);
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
    <section className="grid gap-3 d:max-w-[640px] border-t border-rule pt-4 mt-4" aria-labelledby="poll-h">
      <h3 id="poll-h" tabIndex={-1} className="text-md">{opts ? "Budget poll" : "Ask the group about the budget"}</h3>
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
                <Input id={`p-min-${i}`} type="number" inputMode="numeric" required min={1} step={1} value={a} onChange={(e) => set(i, 0, e.target.value)} /></div>
              <div className="grid gap-1 min-w-0"><Label htmlFor={`p-max-${i}`}>Up to (₹)</Label>
                <Input id={`p-max-${i}`} type="number" inputMode="numeric" required min={1} step={1} value={b} onChange={(e) => set(i, 1, e.target.value)} /></div>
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

type Person = { id: string; name: string; role: "admin" | "member" };

function Admins({ group, reload }: TabProps) {
  const gid = group.id;
  const [people, setPeople] = useState<Person[] | null>(null);
  const [me, setMe] = useState("");
  const [pick, setPick] = useState("");
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [loadErr, setLoadErr] = useState(false);
  const made = useRef(false);
  const load = () => {
    setLoadErr(false);
    Promise.all([api<Person[]>("GET", `/api/groups/${gid}/members`), api<Me>("GET", "/api/me")])
      .then(([p, m]) => { setPeople(p); setMe(m.id); }, () => setLoadErr(true));
  };
  useEffect(load, [gid]);
  const run = async (method: "POST" | "DELETE", path: string, body: unknown, done: () => void) => {
    setBusy(true);
    setError("");
    try { await api(method, `/api/groups/${gid}/${path}`, body); done(); }
    catch (e) { setError(capMessage(e) || (e instanceof ApiError && e.code === "last_admin" ? e.message : "That didn't go through. Try again.")); }
    setBusy(false);
  };
  const loadFailed = loadErr && (
    <div className="grid gap-2 justify-items-start">
      <p className="err-text" role="alert">We couldn't load the admins.</p>
      <Button variant="secondary" size="sm" type="button" onClick={load}>Try again</Button>
    </div>
  );
  if (!people) return loadFailed ? <section className="span-all">{loadFailed}</section> : null;
  const admins = people.filter((p) => p.role === "admin");
  const members = people.filter((p) => p.role !== "admin");
  const chosen = members.find((p) => p.id === pick) ?? members[0];
  const full = admins.length >= 3;
  const stepDown = admins.length > 1 && admins.some((a) => a.id === me);
  return (
    <section className="grid gap-2 span-all content-start border-t border-rule pt-4" aria-labelledby="ad-h">
      <h2 id="ad-h" tabIndex={-1}>Admins</h2>
      <p className="small">Up to 3 people can organise this group. Admins can change settings, run the draw and moderate. None of them can see who has whom.</p>
      <ul className="rows d:max-w-[640px]">
        {admins.map((p) => (
          <li key={p.id} className="row">
            <span className="font-semibold [overflow-wrap:anywhere]">{p.name}{p.id === me ? " (you)" : ""}</span>
            {p.id === me && stepDown && (
              <AlertDialog onOpenChange={() => setError("")}>
                <AlertDialogTrigger asChild><Button variant="secondary" size="sm" type="button">Step down</Button></AlertDialogTrigger>
                <AlertDialogContent onEscapeKeyDown={(e) => busy && e.preventDefault()}>
                  <AlertDialogTitle>Step down as admin?</AlertDialogTitle>
                  <AlertDialogDescription>You'll stay in the group, but you won't be able to change settings, run the draw or moderate.</AlertDialogDescription>
                  {error && <p className="err-text" role="alert">{error}</p>}
                  <AlertDialogFooter>
                    <AlertDialogCancel disabled={busy}>Not yet</AlertDialogCancel>
                    <Button type="button" disabled={busy} onClick={() => run("DELETE", "admins/me", undefined, reload)}>{busy ? "Stepping down…" : "Yes, step down"}</Button>
                  </AlertDialogFooter>
                </AlertDialogContent>
              </AlertDialog>
            )}
          </li>
        ))}
      </ul>
      {!full && chosen && (
        <div className="flex flex-wrap items-end gap-3 d:max-w-[640px]">
          <div className="grid gap-1 min-w-0 flex-[1_1_14rem]">
            <Label htmlFor="ad-pick">Add a co-admin</Label>
            <select id="ad-pick" className={SELECT} value={chosen.id} onChange={(e) => setPick(e.target.value)}>
              {members.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </div>
          <AlertDialog open={open} onOpenChange={(o) => { if (!busy) { setOpen(o); setError(""); } }}>
            <AlertDialogTrigger asChild><Button variant="secondary" className="min-h-[52px]" type="button">Make co-admin</Button></AlertDialogTrigger>
            <AlertDialogContent onEscapeKeyDown={(e) => busy && e.preventDefault()} onCloseAutoFocus={(e) => {
              // After a success, land on the heading above the new admin list.
              if (made.current) { e.preventDefault(); made.current = false; document.getElementById("ad-h")?.focus(); }
            }}>
              <AlertDialogTitle>Make {chosen.name} a co-admin?</AlertDialogTitle>
              <AlertDialogDescription>They'll be able to change settings, run the draw and moderate. They still won't see who has whom.</AlertDialogDescription>
              {error && <p className="err-text" role="alert">{error}</p>}
              <AlertDialogFooter>
                <AlertDialogCancel disabled={busy}>Not yet</AlertDialogCancel>
                <Button type="button" disabled={busy} onClick={() => run("POST", "admins", { userId: chosen.id }, () => {
                  setPeople(people.map((x) => (x.id === chosen.id ? { ...x, role: "admin" } : x)));
                  made.current = true; setPick(""); setOpen(false); load();
                  // If that filled the last seat, this whole picker (and its dialog) unmounts: focus the heading directly.
                  requestAnimationFrame(() => document.getElementById("ad-h")?.focus());
                })}>{busy ? "Making co-admin…" : "Make co-admin"}</Button>
              </AlertDialogFooter>
            </AlertDialogContent>
          </AlertDialog>
        </div>
      )}
      {loadFailed}
    </section>
  );
}
