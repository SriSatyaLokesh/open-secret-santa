import { useEffect, useState } from "react";
import { api, inr, loadTrouble, type SharedCard } from "../api";
import type { TabProps } from "./Group";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

/** Cards other members chose to share with me. Read-only; blank fields are skipped. */
export function Shared({ group }: TabProps) {
  const [list, setList] = useState<SharedCard[] | null>(null);
  const [failed, setFailed] = useState<unknown>(false);
  const load = () => { setFailed(false); api<SharedCard[]>("GET", `/api/groups/${group.id}/shared-cards`).then(setList, setFailed); };
  useEffect(load, [group.id]);

  if (failed)
    return (
      <Alert variant="error" role="alert" className="d:max-w-[62ch]">
        <h1 className="text-xl max-w-none">We couldn't load shared cards</h1>
        <p className="muted">{loadTrouble(failed)}</p>
        <Button type="button" onClick={load}>Try again</Button>
      </Alert>
    );
  if (!list)
    return (
      <div className="grid gap-4" aria-busy="true" role="status">
        <span className="sr-only">Loading shared cards…</span>
        <Skeleton className="h-8 w-1/2" />
        {[0, 1].map((i) => <Skeleton key={i} className="h-16 rounded-card" />)}
      </div>
    );
  return (
    <div className="grid gap-4 d:max-w-[62ch]">
      <h1>{group.openCards ? "Everyone's cards" : "Shared with you"}</h1>
      {group.openCards && <p className="muted">An admin opened all cards to the group. Keep addresses to yourself. People with nothing on their card aren't listed.</p>}
      {list.length === 0 ? group.openCards ? <p>Nobody else has filled in their card yet.</p> : (
        <div className="grid gap-1">
          <p>Nobody has shared their card with you yet.</p>
          <p className="muted">You choose who sees your own card under "Who can see your card and wishlist" on My card.</p>
        </div>
      ) : (
        <div className="grid gap-3">{list.map((p) => <Person key={p.id} p={p} />)}</div>
      )}
    </div>
  );
}

function Person({ p }: { p: SharedCard }) {
  const [copied, setCopied] = useState("");
  const { about, allergies, pleaseNo, address } = p.card;
  const copy = () => navigator.clipboard.writeText(address).then(() => setCopied("Copied"), () => setCopied("Couldn't copy. Select the address instead."));
  const field = (t: string, v: string, cls = "") => v && <div><dt className="small">{t}</dt><dd className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${cls}`}>{v}</dd></div>;
  return (
    <details className="acc">
      <summary>
        <span className="flex-1 min-w-0 [overflow-wrap:anywhere]"><strong>{p.name}</strong>{(p.team || p.projects.length > 0) && <small className="block">{[p.team, p.projects.join(", ")].filter(Boolean).join(" · ")}</small>}</span>
        <span className="small shrink-0">Open card</span>
      </summary>
      <div className="acc__body">
        <dl className="grid gap-3 m-0">
          {address && (
            <div><dt className="small">Address</dt>
              <dd className="grid gap-2 justify-items-start"><span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{address}</span>
                <span className="flex items-center gap-3"><Button type="button" variant="secondary" size="sm" onClick={copy} aria-label={`Copy ${p.name}'s address`}>Copy</Button>
                  <span className="small" role="status">{copied}</span></span></dd></div>
          )}
          {field("About", about)}
          {field("Allergies", allergies)}
          {field("Please no", pleaseNo, "text-error")}
          {p.wishlist.length > 0 && (
            <div><dt className="small">Wishlist</dt>
              <dd><ul className="wish">{p.wishlist.map((w) => (
                <li key={w.id}>
                  <div className="flex-1 min-w-0 [overflow-wrap:anywhere]">
                    <div className="font-semibold">{w.link ? <a href={w.link} target="_blank" rel="noopener noreferrer">{w.title}</a> : w.title}</div>
                    {w.notes && <div className="small">{w.notes}</div>}
                  </div>
                  <span className="tabular-nums whitespace-nowrap">{w.price != null ? inr(w.price) : ""}</span>
                </li>))}</ul></dd></div>
          )}
        </dl>
      </div>
    </details>
  );
}
