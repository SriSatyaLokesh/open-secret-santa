import { useEffect, useState } from "react";
import { api, ApiError, capMessage, type Me } from "../../api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import type { TabProps } from "../Group";
import { Confirm, LoadFailed, Loading } from "./common";
import { Requests } from "./Requests";

// Privacy-safe by construction: the server sends nothing else (no sit-out, pairs, card content).
type Row = { id: string; name: string; role: "admin" | "member"; restricted: boolean; joinedAt: string; cardParts: number; opened: boolean | null };
type Filter = "all" | "unopened" | "nocard";
const FILTERS: [Filter, string][] = [["all", "All"], ["unopened", "Not opened"], ["nocard", "Card not started"]];

const joined = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export function Members({ group, reload }: TabProps) {
  const gid = group.id;
  const [rows, setRows] = useState<Row[] | null>(null);
  const [me, setMe] = useState("");
  const [failed, setFailed] = useState<unknown>(false);
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const [confirm, setConfirm] = useState({ id: "", act: "" }); // act: "remove" | "admin" | "restrict"
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState({ id: "", msg: "" });
  const load = () => {
    setFailed(false);
    Promise.all([api<Row[]>("GET", `/api/groups/${gid}/admin/members`), api<Me>("GET", "/api/me")])
      .then(([r, m]) => { setRows(r); setMe(m.id); }, (e) => setFailed(e));
  };
  useEffect(load, [gid, group.drawState]);

  if (failed) return <LoadFailed error={failed} retry={load} />;
  if (!rows) return <Loading />;

  const drawing = group.drawState === "drawn" || group.drawState === "locked";
  const seatsLeft = rows.filter((r) => r.role === "admin").length < 3;
  const needle = q.trim().toLocaleLowerCase();
  const shown = rows.filter((r) =>
    r.name.toLocaleLowerCase().includes(needle)
    && (filter === "all" || (filter === "unopened" ? r.opened === false : r.cardParts === 0)));

  const run = async (r: Row, method: "POST" | "DELETE", path: string, body?: unknown) => {
    setBusy(true);
    setError({ id: "", msg: "" });
    try {
      await api(method, `/api/groups/${gid}/${path}`, body);
      setConfirm({ id: "", act: "" });
      load();
      await reload();
      requestAnimationFrame(() => document.getElementById("mem-h")?.focus());
    } catch (e) {
      setError({ id: r.id, msg: capMessage(e) || (e instanceof ApiError && e.status !== 500 && e.code !== "network" ? e.message : "That didn't go through. Try again.") });
      if (e instanceof ApiError && (e.status === 404 || e.status === 409)) { setConfirm({ id: "", act: "" }); load(); }
    }
    setBusy(false);
  };
  const remind = (name: string) =>
    `https://wa.me/?text=${encodeURIComponent(`Hi ${name}, a quick reminder to check in on our Secret Santa group ${group.name} when you get a minute: ${location.origin}/g/${gid}`)}`;

  return (
    <section className="grid gap-4 content-start min-w-0" aria-labelledby="mem-h">
      <div className="grid gap-1">
        <h1 id="mem-h" tabIndex={-1}>Members</h1>
        <p className="small">{rows.length} {rows.length === 1 ? "person" : "people"} in the group. You never see who sits out, who has whom, or what's on anyone's card.</p>
      </div>

      <Requests group={group} reload={reload} onAdmitted={load} />

      <div className="flex flex-wrap items-end gap-3">
        <div className="grid gap-1 min-w-0 flex-[1_1_14rem] max-w-[320px]">
          <Label htmlFor="mem-q">Search members</Label>
          <Input id="mem-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" />
        </div>
        <ToggleGroup type="single" variant="opt" aria-label="Show" value={filter} onValueChange={(v) => v && setFilter(v as Filter)}>
          {FILTERS.map(([k, l]) => <ToggleGroupItem key={k} value={k}>{l}</ToggleGroupItem>)}
        </ToggleGroup>
      </div>

      {shown.length === 0 ? <p className="empty" role="status">Nobody matches.</p> : (
        <table className="mtable">
          <caption className="sr-only">Group members</caption>
          <thead><tr><th scope="col">Name</th><th scope="col">Role</th><th scope="col">Joined</th><th scope="col">Card</th><th scope="col">Opened</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          <tbody>
            {shown.map((r) => {
              const mine = r.id === me;
              const canManage = !mine && r.role === "member";
              const canPromote = seatsLeft && r.role === "member" && !r.restricted;
              const asking = confirm.id === r.id ? confirm.act : "";
              return (
                <tr key={r.id}>
                  <th scope="row" className="[overflow-wrap:anywhere]">{r.name}{mine ? " (you)" : ""}</th>
                  <td data-label="Role">{r.role === "admin" ? "Admin" : r.restricted ? "Restricted" : "Member"}</td>
                  <td data-label="Joined" className="tabular-nums">{joined(r.joinedAt)}</td>
                  <td data-label="Card" className="tabular-nums">{r.cardParts} of 4</td>
                  <td data-label="Opened">{r.opened === null
                    ? <><span aria-hidden="true">—</span><span className="sr-only">Hidden to keep Santas private</span></>
                    : r.opened ? "Yes" : "Not yet"}</td>
                  <td className="mtable__act">
                    {asking === "remove" ? (
                      <Confirm text={`Remove ${r.name}? Their card and wishlist are deleted.${drawing ? " The draw is repaired automatically, and nobody is shown who had whom." : ""} They can ask to rejoin with the invite code.`} yes="Yes, remove"
                        onYes={() => run(r, "DELETE", `members/${r.id}`)} onNo={() => setConfirm({ id: "", act: "" })} primary={false} busy={busy} back={`rm-${r.id}`} />
                    ) : asking === "restrict" ? (
                      <Confirm text={`Restrict ${r.name}? They can't open the group or do anything in it until you unrestrict them. Their match, if any, stays as it is.`} yes="Restrict"
                        onYes={() => run(r, "POST", `members/${r.id}/restrict`)} onNo={() => setConfirm({ id: "", act: "" })} primary={false} busy={busy} back={`rs-${r.id}`} />
                    ) : asking === "admin" ? (
                      <Confirm text={`Make ${r.name} a co-admin? They'll be able to change settings, run the draw and moderate. They still won't see who has whom.`} yes="Make co-admin"
                        onYes={() => run(r, "POST", "admins", { userId: r.id })} onNo={() => setConfirm({ id: "", act: "" })} primary={false} busy={busy} back={`ad-${r.id}`} />
                    ) : (
                      <div className="mtable__btns">
                        {r.opened !== true && !mine && (
                          <Button variant="secondary" size="sm" asChild>
                            <a target="_blank" rel="noopener noreferrer" aria-label={`Remind on WhatsApp: ${r.name}`} href={remind(r.name)}>Remind</a>
                          </Button>
                        )}
                        {canPromote && <Button id={`ad-${r.id}`} variant="secondary" size="sm" type="button" aria-label={`Make admin: ${r.name}`} onClick={() => setConfirm({ id: r.id, act: "admin" })}>Make admin</Button>}
                        {canManage && (r.restricted
                          ? <Button variant="secondary" size="sm" type="button" disabled={busy} aria-label={`Unrestrict ${r.name}`} onClick={() => run(r, "POST", `members/${r.id}/unrestrict`)}>Unrestrict</Button>
                          : <Button id={`rs-${r.id}`} variant="secondary" size="sm" type="button" aria-label={`Restrict ${r.name}`} onClick={() => setConfirm({ id: r.id, act: "restrict" })}>Restrict</Button>)}
                        {canManage && <Button id={`rm-${r.id}`} variant="ghost" size="sm" type="button" aria-label={`Remove ${r.name}`} onClick={() => setConfirm({ id: r.id, act: "remove" })}>Remove</Button>}
                      </div>
                    )}
                    {error.id === r.id && <p className="err-text" role="alert">{error.msg}</p>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </section>
  );
}
