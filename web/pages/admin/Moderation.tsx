import { useEffect, useState } from "react";
import { api } from "../../api";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { TabProps } from "../Group";
import { Confirm, LoadFailed, Loading, type Board } from "./common";

type Report = { messageId: string; body: string; createdAt: string };

export function Moderation({ group }: TabProps) {
  const gid = group.id;
  const [board, setBoard] = useState<Board | null>(null);
  const [reports, setReports] = useState<(Report & { closed?: boolean })[]>([]);
  const [failed, setFailed] = useState<unknown>(false);
  const [confirm, setConfirm] = useState(""); // "hide:<messageId>"
  const [error, setError] = useState("");
  const load = () => {
    setFailed(false);
    Promise.all([api<Board>("GET", `/api/groups/${gid}/board`), api<Report[]>("GET", `/api/groups/${gid}/admin/reports`)])
      .then(([b, r]) => { setBoard(b); setReports(r); }, (e) => setFailed(e));
  };
  useEffect(load, [gid, group.drawState]);

  const mod = (r: Report, what: "hide" | "close-thread") =>
    api("POST", `/api/groups/${gid}/admin/messages/${r.messageId}/${what}`).then(
      () => {
        setReports((rs) => (what === "hide" ? rs.filter((x) => x.messageId !== r.messageId) : rs.map((x) => (x.messageId === r.messageId ? { ...x, closed: true } : x))));
        // The hidden row and its buttons are gone; land on the section heading.
        if (what === "hide") requestAnimationFrame(() => document.getElementById("rp-h")?.focus());
      },
      () => {
        setError("That didn't go through. Try again.");
        // The confirm box is gone; return to the row's Hide button, or the heading if the row went meanwhile.
        if (what === "hide") requestAnimationFrame(() => (document.getElementById(`hide-${r.messageId}`) ?? document.getElementById("rp-h"))?.focus());
      },
    );

  if (failed) return <LoadFailed error={failed} retry={load} />;
  if (!board) return <Loading />;

  return (
    <div className="grid gap-(--space-xl) d:max-w-[640px]">
      <h1>Moderation</h1>
      <section className="grid gap-2 content-start" aria-labelledby="rp-h">
        <h2 id="rp-h" tabIndex={-1}>Reported messages</h2>
        <p className="small">Text only. You never see who wrote it.</p>
        {reports.length ? (
          <ul className="rows">
            {reports.map((r) => (
              <li key={r.messageId} className="row">
                <p className="basis-full [overflow-wrap:anywhere]">“{r.body}”</p>
                <span className="small tabular-nums">Reported {new Date(r.createdAt + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short" })}</span>
                {confirm === `hide:${r.messageId}` ? (
                  <div className="basis-full">
                    <Confirm text="Hide this message? It's removed from the thread for both of them, and this can't be undone." yes="Yes, hide it"
                      onYes={() => { setConfirm(""); mod(r, "hide"); }} onNo={() => setConfirm("")} primary={false} busy={false} back={`hide-${r.messageId}`} />
                  </div>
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
        ) : <p className="empty">Nothing reported. If someone reports a Hint &amp; Guess message, it shows up here.</p>}
        {error && <p className="err-text" role="alert">{error}</p>}
      </section>

      <section className="grid gap-2 content-start" aria-labelledby="bk-h">
        <h2 id="bk-h">Needs a backup gift</h2>
        <p className="small">These people may not get a gift in time. Only they are named.</p>
        {board.needsBackup.length ? (
          <ul className="rows">{board.needsBackup.map((m) => <li key={m.id} className="row"><span className="font-semibold [overflow-wrap:anywhere]">{m.name} needs a backup gift</span></li>)}</ul>
        ) : <p className="empty">No one needs a backup right now.</p>}
      </section>
    </div>
  );
}
