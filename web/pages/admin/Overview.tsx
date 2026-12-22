import { useEffect, useId, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, fmtDate } from "../../api";
import { GiftTag } from "../../components/GiftTag";
import { Alert } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { addDays, todayIn } from "../../lib/dates";
import type { TabProps } from "../Group";
import { Confirm, LoadFailed, Loading, reminder, whatsApp, type Board, type Named } from "./common";

const DRAW_ERR: Record<string, string> = {
  details_missing: "Some people still need to add their country, address or phone number. They're listed under Details missing. No names were drawn.",
  draw_impossible: "No fair draw exists with the current never-pair choices. Ask people to loosen one, or let one person sit out. No names were drawn.",
  group_locked: "Someone has already opened their match, so the draw can't run again.",
};

const Nudges = ({ people, text }: { people: Named[]; text: string }) => (
  <ul className="rows">
    {people.map((m) => (
      <li key={m.id} className="row"><span className="font-semibold [overflow-wrap:anywhere]">{m.name}</span>
        <Button variant="secondary" size="sm" asChild>
          <a target="_blank" rel="noopener noreferrer" aria-label={`Nudge on WhatsApp: ${m.name}`} href={whatsApp(text)}>Nudge on WhatsApp</a>
        </Button></li>
    ))}
  </ul>
);

export function Overview({ group, reload }: TabProps) {
  const gid = group.id;
  const [board, setBoard] = useState<Board | null>(null);
  const [failed, setFailed] = useState<unknown>(false);
  const [confirm, setConfirm] = useState(""); // "draw" or "reveal"
  const [copied, setCopied] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState({ at: "", msg: "" });
  const drewRef = useRef(false);
  const load = () => {
    setFailed(false);
    api<Board>("GET", `/api/groups/${gid}/board`).then(setBoard, (e) => setFailed(e));
  };
  useEffect(load, [gid, group.drawState]);

  const act = async (path: string, done: () => void) => {
    setBusy(true);
    setError({ at: "", msg: "" });
    try { await api("POST", `/api/groups/${gid}/${path}`); setConfirm(""); done(); }
    catch (e) {
      setError({ at: path, msg: (e instanceof ApiError && (DRAW_ERR[e.code] || (e.code === "too_few" && e.message))) || "That didn't go through. Try again." });
      if (e instanceof ApiError && e.code === "group_locked") { drewRef.current = true; setConfirm(""); reload(); load(); }
      if (e instanceof ApiError && e.code === "details_missing") { setConfirm(""); load(); }
    }
    setBusy(false);
  };

  if (failed) return <LoadFailed error={failed} retry={load} />;
  if (!board) return <Loading />;

  const drawn = group.drawState !== "open";
  // The group prop can lag the server (opening a match locks the draw); the board's count is fresher.
  const locked = group.drawState === "locked" || (group.drawState === "drawn" && board.opened > 0);
  const playing = board.joined - board.sittingOut;
  const waiting = playing - board.opened;
  const n = group.certificate?.participants ?? playing;
  const remote = group.groupType === "remote";
  const none = group.revealMode === "none"; // the game ends, but no Santa is ever shown
  const late = Date.now() >= Date.parse(group.lateAt);
  const due = remote && todayIn(group.timezone) > group.revealDate!; // the planned day is over and nobody approved
  // People can still join after the draw, until the late window (spec 5.3).
  const invite = !drawn || (group.drawState !== "revealed" && !late);
  const now = none ? "End the game now" : "Reveal now";
  const short = 4 - Math.max(0, playing - (board.missingDetails?.length ?? 0));
  const missing = board.missingDetails ?? [];
  const eligible = Math.max(0, playing - missing.length);
  const next = group.drawState === "revealed" ? (none ? "Game ended" : "Revealed")
    : remote && drawn && due ? (none ? "End the game" : "Reveal everyone's Santa")
    : remote && drawn && late ? `${none ? "Game ends on" : "Reveal planned for"} ${fmtDate(group.revealDate!)}`
    : locked ? "Gifts are on their way"
    : drawn ? "Waiting for everyone to open their match"
    : short > 0 ? `${short} more ${short === 1 ? "person" : "people"} needed to draw`
    : "Ready to draw";
  const confirmBox = (text: string, yes: string, onYes: () => void, primary: boolean, back: string) =>
    <Confirm text={text} yes={yes} onYes={onYes} onNo={() => setConfirm("")} primary={primary} busy={busy} back={back} />;
  const openDraw = () => {
    drewRef.current = false;
    if (error.at === "draw") setError({ at: "", msg: "" });
    setConfirm("draw");
  };
  const closeDraw = (o: boolean) => {
    if (!o) {
      setConfirm("");
      if (error.at === "draw") setError({ at: "", msg: "" });
    }
  };
  // The button that started the draw is gone afterwards; focus the certificate once it has rendered.
  const runDraw = () => act("draw", async () => {
    drewRef.current = true;
    await reload();
    requestAnimationFrame(() => document.getElementById("cert")?.focus());
  });
  const errNote = (at: string) => error.at === at && <p className="err-text" role="alert">{error.msg}</p>;
  const link = `${location.origin}/join/${group.code}`;
  const copy = () =>
    navigator.clipboard.writeText(link).then(
      () => setCopied("Copied. Paste it anywhere."),
      () => setCopied(`Couldn't copy. The link is ${link}`),
    );
  const redraw = group.drawState === "drawn" && !locked && (
    <section className="grid gap-2 span-all">
      <p className="small">Nobody has opened their match yet, so you can still run the draw again. Opening your own match locks the draw.</p>
      <Button id="redraw-btn" variant="secondary" size="sm" className="justify-self-start" type="button" onClick={openDraw}>Run draw again</Button>
      {confirm !== "draw" && errNote("draw")}
    </section>
  );

  const inviteBox = invite && (
    <section className="grid gap-2 content-start" aria-labelledby="in-h">
      <h2 id="in-h">Invite people</h2>
      <p>Invite code <strong className="font-outlier tracking-wider">{group.code}</strong></p>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" size="sm" type="button" onClick={copy}>Copy invite link</Button>
        <Button variant="secondary" size="sm" asChild>
          <a target="_blank" rel="noopener noreferrer" href={whatsApp(link)}>Share on WhatsApp</a>
        </Button>
      </div>
      <p className="text-sm text-mint-deep min-h-[1.4em] [overflow-wrap:anywhere]" role="status">{copied}</p>
    </section>
  );

  return (
    <div className="boardv">
      <div className="grid gap-1 span-all">
        <h1 className="[overflow-wrap:anywhere]">{group.name}</h1>
        <p className="muted">{drawn ? `${remote ? "Gifts opened" : "Exchange"} on ${fmtDate(group.exchangeDate)}` : "Not drawn yet."}</p>
        <p className="nextstep"><span>Next step</span>{next}</p>
      </div>

      {drawn && (
        <section className="grid gap-3 span-all" aria-labelledby="sb-h">
          <h2 id="sb-h">Board</h2>
          <dl className="stats stats--tiles">
            {([["Joined", board.joined], ["Opened", board.opened], ["Sent", board.sent], ["Received", board.received], ["Confirmed", board.confirmed], ["Overdue", board.overdue]] as const).map(([l, v]) => (
              <div key={l} className={`stat ${l === "Overdue" && v ? "stat--warn" : ""}`}><dt>{l}</dt><dd>{v}</dd></div>
            ))}
          </dl>
          <div className="bar" role="img" aria-label={`${board.confirmed} of ${playing} gifts confirmed`}><i style={{ width: `${playing ? (board.confirmed / playing) * 100 : 0}%` }} /></div>
          <p className="small tabular-nums">{board.confirmed} of {playing} gifts confirmed</p>
        </section>
      )}

      {!drawn ? (
        <GiftTag className="span-all max-w-[34rem]" aria-labelledby="dr-h">
          <h2 id="dr-h" className="text-xl">Run the draw</h2>
          <dl className="stats stats--3">
            <div className="stat"><dt>Joined</dt><dd>{board.joined}</dd></div>
            <div className="stat"><dt>Sitting out</dt><dd>{board.sittingOut}</dd></div>
            <div className="stat"><dt>Playing</dt><dd>{eligible}</dd></div>
          </dl>
          {eligible < 4 ? <p>You need at least 4 people with complete details playing. Share the code <strong className="font-outlier">{group.code}</strong> and check back.</p>
            : missing.length ? <p id="draw-why">{missing.length === 1 ? "1 person is" : `${missing.length} people are`} missing required details (country{remote && ", address or phone number"}) and will be marked as sitting out when you run the draw.</p>
            : <p>You play too, so the draw stays hidden from you as well.</p>}
          <Button id="draw-btn" className="justify-self-start" type="button" disabled={eligible < 4} aria-describedby={eligible >= 4 && missing.length ? "draw-why" : undefined} onClick={openDraw}>Run draw</Button>
          {confirm !== "draw" && errNote("draw")}
        </GiftTag>
      ) : (
        <GiftTag id="cert" tabIndex={-1} variant="coral" className="span-all max-w-[34rem]" role="status">
          <strong className="text-xl font-semibold tabular-nums">{n} people, {n} Santas, verified</strong>
          <span className="text-ink-2 text-sm">Everyone gives one gift and gets one. You can't see who drew whom, and neither can we.</span>
        </GiftTag>
      )}
      {redraw}
      {locked && <p className="small span-all">The draw is locked: {board.opened} {board.opened === 1 ? "person has" : "people have"} opened their match.</p>}
      {locked && confirm !== "draw" && error.at === "draw" && <p className="err-text span-all" role="alert">{error.msg}</p>}

      {!(remote && drawn) && inviteBox}

      {(group.drawState === "drawn" || group.drawState === "locked") && (
        <section className="grid gap-2 content-start">
          <h2>{none ? "End the game" : "Reveal"}</h2>
          {group.guessed && <p className="tabular-nums">{group.guessed.found} of {group.guessed.total} have guessed their Santa</p>}
          {confirm === "reveal"
            ? confirmBox(none ? "End the game now? Hints and guesses stop, and nobody's Santa is shown. This can't be undone."
                : `Reveal everyone's Santa now? This ends the game${due ? "" : " early"} and can't be undone. You'll find out your own Santa too.`,
              none ? "Yes, end it now" : "Yes, reveal now", () => act("reveal", reload), due, "reveal-btn")
            : remote ? (
              <>
                <p>{due ? `The planned day, ${fmtDate(group.revealDate!)}, has passed.` : `Planned for ${fmtDate(group.revealDate!)}.`} {none ? "The game goes on until an admin ends it." : "Nothing is revealed until an admin approves."}</p>
                <p className="small">If nobody does, it {none ? "ends" : "happens"} on its own on {fmtDate(addDays(group.revealDate!, group.graceDays))} at 9:00 am, {group.timezone.replace(/_/g, " ")} time.</p>
                {late && board.overdue > 0 && <p className="font-semibold">{board.overdue === 1 ? "1 gift hasn't" : `${board.overdue} gifts haven't`} been marked received.</p>}
                <div className="flex flex-wrap gap-3 items-center mt-2">
                  <Button id="reveal-btn" variant={due ? "default" : "secondary"} type="button" onClick={() => setConfirm("reveal")}>{now}</Button>
                  <Button variant="ghost" asChild><Link to={`/g/${gid}/admin/settings`}>Change the date</Link></Button>
                </div>
              </>
            ) : (
              <>
                <p className="small">{none ? "The game ends" : "Reveal happens"} on its own at 9:00 am on {fmtDate(group.exchangeDate)}, {group.timezone.replace(/_/g, " ")} time.</p>
                <Button id="reveal-btn" variant="secondary" className="justify-self-start" type="button" onClick={() => setConfirm("reveal")}>{now}</Button>
              </>
            )}
          {errNote("reveal")}
        </section>
      )}
      {group.drawState === "revealed" && <p className="small span-all" role="status">{none ? "The game has ended." : "Revealed. Everyone can see their Santa now."}</p>}
      {group.drawState === "revealed" && group.revealMode === "party" && <Button asChild className="justify-self-start span-all"><Link to={`/g/${gid}/reveal`}>See who gave to whom</Link></Button>}

      {missing.length > 0 && (
        <section className="grid gap-2 content-start" aria-labelledby="na-h">
          <h2 id="na-h">Details missing</h2>
          <p className="small">{`These people still need to add their country${remote ? ", address or phone number" : ""}. ${group.openCards ? "Cards are open, so everyone in the group can see it once it's added." : "Only their Santa sees it once it's added, unless they share their card."}`}</p>
          <Nudges people={missing} text={`Please fill in the required details on your card in our Secret Santa group ${group.name}: ${location.origin}/g/${gid}`} />
        </section>
      )}
      {remote && drawn && inviteBox}

      {drawn && (
        <section className="grid gap-2 content-start" aria-labelledby="no-h">
          <h2 id="no-h">Not opened yet</h2>
          {waiting > 0 ? (
            <>
              <p className="font-semibold">{waiting} {waiting === 1 ? "person hasn't" : "people haven't"} opened their match.</p>
              <p className="small">You only see the number, so nobody can work out a Santa.</p>
              {group.drawState !== "revealed" && (
                <Button variant="secondary" size="sm" className="justify-self-start" asChild>
                  <a target="_blank" rel="noopener noreferrer" href={reminder(group)}>Remind the group on WhatsApp</a>
                </Button>
              )}
            </>
          ) : <p className="muted">Everyone has opened their match.</p>}
        </section>
      )}

      <DrawConfirmDialog
        open={confirm === "draw" && (!drawn || (group.drawState === "drawn" && !locked))}
        onOpenChange={closeDraw}
        onClosed={() => {
          if (!drewRef.current) document.getElementById(drawn ? "redraw-btn" : "draw-btn")?.focus();
          drewRef.current = false;
        }}
        board={board}
        playing={playing}
        drawn={drawn}
        remote={remote}
        busy={busy}
        error={error.at === "draw" ? error.msg : ""}
        onConfirm={runDraw}
      />
    </div>
  );
}

function DrawConfirmDialog({
  open, onOpenChange, onClosed, board, playing, drawn, remote, busy, error, onConfirm,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onClosed: () => void;
  board: Board;
  playing: number;
  drawn: boolean;
  remote: boolean;
  busy: boolean;
  error: string;
  onConfirm: () => void;
}) {
  const [typed, setTyped] = useState("");
  const inputId = useId();
  const helpId = useId();

  useEffect(() => {
    setTyped("");
  }, [open]);

  const missingCount = board.missingDetails?.length ?? 0;
  const eligible = Math.max(0, playing - missingCount);
  const warnings: string[] = [];
  if (board.notFilled > 0) {
    warnings.push(`${board.notFilled} ${board.notFilled === 1 ? "person hasn't" : "people haven't"} filled in their card or wishlist yet.`);
  }
  if (board.pendingRequests > 0) {
    warnings.push(`${board.pendingRequests} join ${board.pendingRequests === 1 ? "request is" : "requests are"} still waiting for approval.`);
  }
  if (missingCount > 0) {
    warnings.push(`${missingCount} ${missingCount === 1 ? "person is" : "people are"} missing required details (country${remote ? ", address or phone number" : ""}) and will be marked as sitting out (not included in the draw).`);
  }

  const rows: [string, number, boolean?][] = [
    ["Joined", board.joined],
    ["Playing", eligible],
    ["Sitting out", board.sittingOut],
    ["Cards not filled yet", board.notFilled, board.notFilled > 0],
    ["Pending join requests", board.pendingRequests, board.pendingRequests > 0],
    ...(missingCount > 0 ? ([["Missing details (will sit out)", missingCount, true]] as [string, number, boolean?][]) : []),
  ];

  const ready = typed.trim() === "DRAW" && !busy;

  return (
    <AlertDialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <AlertDialogContent
        className="gap-3"
        onEscapeKeyDown={(e) => busy && e.preventDefault()}
        onCloseAutoFocus={(e) => { e.preventDefault(); onClosed(); }}
      >
        <AlertDialogTitle>{drawn ? "Run the draw again?" : `Draw names for ${eligible} people?`}</AlertDialogTitle>
        <AlertDialogDescription className="text-sm text-ink-2">
          {drawn
            ? "Everyone gets a new match. Nobody has opened theirs yet, so nothing is lost."
            : "You won't see who got whom. You can run it again until someone opens their match."}
        </AlertDialogDescription>

        <dl className="grid m-0 rounded-stock bg-paper-2 px-4 py-1 divide-y divide-rule text-sm">
          {rows.map(([label, value, warn]) => (
            <div key={label} className="flex items-baseline justify-between gap-4 py-1.5">
              <dt className="text-ink-2">{label}</dt>
              <dd className={`m-0 font-semibold tabular-nums ${warn ? "text-error" : "text-ink"}`}>{value}</dd>
            </div>
          ))}
        </dl>

        {warnings.length > 0 && (
          <Alert variant="notice" className="grid gap-1 shadow-[inset_4px_0_0_var(--color-accent-3)]">
            {warnings.map((w) => <p key={w}>{w}</p>)}
          </Alert>
        )}

        <div className="grid gap-1.5">
          <Label htmlFor={inputId}>
            Type <span className="font-outlier tracking-wider">DRAW</span> to confirm
          </Label>
          <Input
            id={inputId}
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            placeholder="DRAW"
            aria-describedby={helpId}
            disabled={busy}
          />
          <p id={helpId} className="small">Must match DRAW in all caps.</p>
        </div>

        {error && <p className="err-text" role="alert">{error}</p>}

        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Not yet</AlertDialogCancel>
          {/* plain Button, not AlertDialog.Action (which closes): the dialog must stay open to show an error */}
          <Button type="button" onClick={onConfirm} disabled={!ready}>
            {busy ? "Drawing…" : drawn ? "Yes, draw again" : "Yes, run the draw"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
