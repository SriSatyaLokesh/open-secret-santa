import { useEffect, useRef, useState } from "react";
import { api, ApiError, capMessage, type Me } from "../../api";
import { SELECT } from "../../lib/utils";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import type { TabProps } from "../Group";

type Person = { id: string; name: string; role: "admin" | "member" };

export function Admins({ group, reload }: TabProps) {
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
  if (!people) return loadFailed ? <section>{loadFailed}</section> : null;
  const admins = people.filter((p) => p.role === "admin");
  const members = people.filter((p) => p.role !== "admin");
  const chosen = members.find((p) => p.id === pick) ?? members[0];
  const full = admins.length >= 3;
  const stepDown = admins.length > 1 && admins.some((a) => a.id === me);
  return (
    <section className="grid gap-2 content-start" aria-labelledby="ad-h">
      <h1 id="ad-h" tabIndex={-1}>Admins</h1>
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
