import { useEffect, useState, type CSSProperties } from "react";
import { X } from "lucide-react";
import { api, COUNTRY, inr, loadTrouble, type SharedCard } from "../api";
import type { TabProps } from "./Group";
import { GiftTag, tagClass } from "../components/GiftTag";
import { linkHost } from "../lib/utils";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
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
        <div className="tags">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44 mt-7 rounded-card" />)}</div>
      </div>
    );
  return (
    <div className="grid gap-4 min-w-0">
      <h1>{group.openCards ? "Everyone's cards" : "Shared with you"}</h1>
      {group.openCards && <p className="muted max-w-[62ch]">An admin opened all cards to the group. Keep addresses to yourself. People with nothing on their card aren't listed.</p>}
      {list.length === 0 ? group.openCards ? <p>Nobody else has filled in their card yet.</p> : (
        <div className="grid gap-1">
          <p>Nobody has shared their card with you yet.</p>
          <p className="muted">You choose who sees your own card under "Who can see your card and wishlist" on My card.</p>
        </div>
      ) : (
        <>
          <p className="small">Tap a tag to open the card.</p>
          <ul className="tags">{list.map((p) => <li key={p.id}><Person p={p} /></li>)}</ul>
        </>
      )}
    </div>
  );
}

/** A person as a hanging tag. Tapping it opens their whole card as a bigger tag. */
function Person({ p }: { p: SharedCard }) {
  const [copied, setCopied] = useState("");
  const { about, allergies, pleaseNo } = p.card;
  const address = [p.card.address, p.country && COUNTRY[p.country]].filter(Boolean).join("\n");
  const where = p.card.address ? "Address" : "Country";
  const copy = () => navigator.clipboard.writeText(address).then(() => setCopied("Copied"), () => setCopied("Couldn't copy. Select the text instead."));
  const field = (t: string, v: string, cls = "") => v && <div><dt className="small">{t}</dt><dd className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${cls}`}>{v}</dd></div>;
  const line = [p.team, p.projects.join(", ")].filter(Boolean).join(" · "), wishes = p.wishlist.length;
  return (
    <Dialog onOpenChange={() => setCopied("")}>
      <DialogTrigger className={`${tagClass("still")} ptag text-center`}>
        <strong style={{ "--chars": Math.max(...p.name.split(/[\s-]+/).map((w) => w.length)) } as CSSProperties}>{p.name}</strong>
        {line && <small>{line}</small>}
        {wishes > 0 && <small>{wishes} {wishes === 1 ? "wish" : "wishes"}</small>}
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="tagpop top-0 my-auto h-fit max-h-dvh rounded-none bg-transparent bg-none shadow-none px-4 pt-11 pb-5">
        <GiftTag className="m-0">
          <DialogClose asChild><Button type="button" variant="secondary" aria-label="Close" className="sticky top-3 z-2 justify-self-end size-11 min-h-11 p-0 -mt-12 -mb-12"><X size={20} aria-hidden="true" /></Button></DialogClose>
          <div className="grid gap-1 text-center min-w-0 [overflow-wrap:anywhere]">
            <DialogTitle className="text-2xl max-w-none">{p.name}</DialogTitle>
            {line && <p className="small">{line}</p>}
          </div>
          <dl className="grid gap-3 m-0">
            {address && (
              <div><dt className="small">{where}</dt>
                <dd className="grid gap-2 justify-items-start"><span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{address}</span>
                  <span className="flex items-center gap-3"><Button type="button" variant="secondary" size="sm" onClick={copy} aria-label={`Copy ${p.name}'s ${where.toLowerCase()}`}>Copy</Button>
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
                      {w.link && linkHost(w.link) && <div className="small">Goes to {linkHost(w.link)}</div>}
                      {w.notes && <div className="small">{w.notes}</div>}
                    </div>
                    <span className="tabular-nums whitespace-nowrap">{w.price != null ? inr(w.price) : ""}</span>
                  </li>))}</ul></dd></div>
            )}
          </dl>
        </GiftTag>
      </DialogContent>
    </Dialog>
  );
}
