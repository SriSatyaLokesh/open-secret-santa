import { useEffect, useState } from "react";
import { api, ApiError } from "../../api";
import { Button } from "@/components/ui/button";
import type { TabProps } from "../Group";
import { Confirm } from "./common";

type Request = { userId: string; name: string; email: string; requestedAt: string };

const APPROVE_ERR: Record<string, string> = {
  group_full: "The group is full (100 people).",
  country_missing: "They asked before choosing a country. Ask them to withdraw their request and ask again.",
  conflict: "Something changed in the group. Try again.",
};
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });

/** People waiting to join, and the invite code. Approving admits them; their email is shown so an admin can tell two people with the same name apart. */
export function Requests({ group, reload, onAdmitted }: TabProps & { onAdmitted: () => void }) {
  const gid = group.id;
  const [rows, setRows] = useState<Request[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [error, setError] = useState({ id: "", msg: "" });
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState(false);
  const load = () => api<Request[]>("GET", `/api/groups/${gid}/join-requests`).then((r) => (setRows(r), setFailed(false)), () => setFailed(true));
  useEffect(() => { load(); }, [gid]);

  const act = async (id: string, path: string) => {
    setBusy(true);
    setError({ id: "", msg: "" });
    try {
      await api("POST", `/api/groups/${gid}/${path}`);
      if (path === "code/rotate") setResetting(false);
      else if (path.endsWith("/approve")) onAdmitted();
      await Promise.all([load(), reload()]);
    } catch (e) {
      setError({ id, msg: (e instanceof ApiError && (APPROVE_ERR[e.code] || (e.code === "group_locked" && e.message))) || "That didn't go through. Try again." });
      if (e instanceof ApiError && e.status === 404) load();
    }
    setBusy(false);
  };

  return (
    <>
      <section className="grid gap-2 content-start" aria-labelledby="rq-h">
        <h2 id="rq-h">Waiting to join</h2>
        {failed ? (
          <p className="err-text" role="alert">We couldn't load join requests. <Button variant="ghost" type="button" onClick={load}>Try again</Button></p>
        ) : !rows ? <p className="small" role="status">Loading…</p> : rows.length === 0 ? (
          <p className="small">Nobody is waiting. People who open your invite link ask to join, and appear here for you to approve.</p>
        ) : (
          <ul className="grid gap-3 list-none p-0 m-0">
            {rows.map((r) => (
              <li key={r.userId} className="grid gap-1 min-w-0">
                <p className="[overflow-wrap:anywhere]"><b>{r.name}</b> <span className="small">{r.email} · asked {when(r.requestedAt)}</span></p>
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" type="button" disabled={busy} aria-label={`Approve ${r.name}`} onClick={() => act(r.userId, `join-requests/${r.userId}/approve`)}>Approve</Button>
                  <Button variant="ghost" size="sm" type="button" disabled={busy} aria-label={`Decline ${r.name}`} onClick={() => act(r.userId, `join-requests/${r.userId}/decline`)}>Decline</Button>
                </div>
                {error.id === r.userId && <p className="err-text" role="alert">{error.msg}</p>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-2 content-start" aria-labelledby="ic-h">
        <h2 id="ic-h">Invite code</h2>
        <p>Current code <strong className="font-outlier tracking-wider">{group.code}</strong></p>
        {resetting ? (
          <Confirm text="Reset the invite link? The old code stops working at once. People already waiting stay on the list." yes="Reset link"
            onYes={() => act("code", "code/rotate")} onNo={() => setResetting(false)} primary={false} busy={busy} back="ic-reset" />
        ) : <Button id="ic-reset" variant="secondary" size="sm" className="justify-self-start" type="button" onClick={() => setResetting(true)}>Reset invite link</Button>}
        {error.id === "code" && <p className="err-text" role="alert">{error.msg}</p>}
      </section>
    </>
  );
}
