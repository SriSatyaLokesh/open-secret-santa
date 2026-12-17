import { useEffect, useState, type CSSProperties } from "react";
import { X } from "lucide-react";
import { api, ApiError, COUNTRY, inr, loadTrouble, type SharedCard } from "../api";
import type { TabProps } from "./Group";
import { GiftTag, tagClass } from "../components/GiftTag";
import { linkHost } from "../lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

/** Cards other members chose to share with me. Read-only; blank fields are skipped. */
export function Shared({ group }: TabProps) {
  const [list, setList] = useState<SharedCard[] | null>(null);
  const [failed, setFailed] = useState<unknown>(false);
  const load = () => { setFailed(false); api<SharedCard[]>("GET", `/api/groups/${group.id}/shared-cards`).then(setList, setFailed); };
  useEffect(load, [group.id]);

  const setItem = (personId: string, itemId: string, patch: { claimed: boolean; buyingByMe: boolean }) =>
    setList((cur) => cur && cur.map((p) => (p.id === personId ? { ...p, wishlist: p.wishlist.map((x) => (x.id === itemId ? { ...x, ...patch } : x)) } : p)));

  const onClaim = async (personId: string, w: SharedCard["wishlist"][number]) => {
    try {
      if (w.buyingByMe) await api("DELETE", `/api/groups/${group.id}/claims/${w.id}`);
      else await api("POST", `/api/groups/${group.id}/claims`, { itemId: w.id });
      setItem(personId, w.id, { claimed: !w.buyingByMe, buyingByMe: !w.buyingByMe });
    } catch (e) {
      if (e instanceof ApiError && e.code === "already_claimed") setItem(personId, w.id, { claimed: true, buyingByMe: false });
      throw e;
    }
  };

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
      {group.openCards && <p className="muted max-w-[62ch]">An admin opened all cards to the group. Keep addresses and phone numbers to yourself. People with nothing on their card aren't listed.</p>}
      {list.length === 0 ? group.openCards ? <p>Nobody else has filled in their card yet.</p> : (
        <div className="grid gap-1">
          <p>Nobody has shared their card with you yet.</p>
          <p className="muted">You choose who sees your own card under "Who can see your card and wishlist" on My card.</p>
        </div>
      ) : (
        <>
          <p className="small">Tap a tag to open the card.</p>
          <ul className="tags">{list.map((p) => <li key={p.id}><Person p={p} onClaim={onClaim} /></li>)}</ul>
        </>
      )}
    </div>
  );
}

/** A person as a hanging tag. Tapping it opens their whole card as a bigger tag. */
function Person({ p, onClaim }: { p: SharedCard; onClaim: (personId: string, w: SharedCard["wishlist"][number]) => Promise<void> }) {
  const [copiedAddr, setCopiedAddr] = useState("");
  const [copiedPhone, setCopiedPhone] = useState("");
  const [claimErr, setClaimErr] = useState("");
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const { about, allergies, pleaseNo } = p.card;
  const address = [p.card.address, p.country && COUNTRY[p.country]].filter(Boolean).join("\n");
  const phone = p.card.phone.trim();
  const where = p.card.address ? "Address" : "Country";
  const copyAddr = () => navigator.clipboard.writeText(address).then(() => setCopiedAddr("Copied"), () => setCopiedAddr("Couldn't copy. Select the text instead."));
  const copyPhone = () => navigator.clipboard.writeText(phone).then(() => setCopiedPhone("Copied"), () => setCopiedPhone("Couldn't copy. Select the number instead."));
  const claim = async (w: SharedCard["wishlist"][number]) => {
    setClaimErr("");
    setClaimingId(w.id);
    try {
      await onClaim(p.id, w);
    } catch (e) {
      setClaimErr(e instanceof ApiError && e.code === "already_claimed"
        ? "Someone else just marked this item as claimed."
        : "That didn't save. Try again.");
    } finally {
      setClaimingId(null);
    }
  };
  const field = (t: string, v: string, cls = "") => v && <div><dt className="small">{t}</dt><dd className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${cls}`}>{v}</dd></div>;
  const line = [p.team, p.projects.join(", ")].filter(Boolean).join(" · "), wishes = p.wishlist.length;
  return (
    <Dialog onOpenChange={() => { setCopiedAddr(""); setCopiedPhone(""); setClaimErr(""); }}>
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
                  <span className="flex items-center gap-3"><Button type="button" variant="secondary" size="sm" onClick={copyAddr} aria-label={`Copy ${p.name}'s ${where.toLowerCase()}`}>Copy</Button>
                    <span className="small" role="status">{copiedAddr}</span></span></dd></div>
            )}
            {phone && (
              <div><dt className="small">Phone</dt>
                <dd className="grid gap-2 justify-items-start"><span className="tabular-nums [overflow-wrap:anywhere]">{phone}</span>
                  <span className="flex items-center gap-3"><Button type="button" variant="secondary" size="sm" onClick={copyPhone} aria-label={`Copy ${p.name}'s phone number`}>Copy</Button>
                    <span className="small" role="status">{copiedPhone}</span></span></dd></div>
            )}
            {field("About", about)}
            {field("Allergies", allergies)}
            {field("Please no", pleaseNo, "text-error")}
            {p.wishlist.length > 0 && (
              <div><dt className="small">Wishlist</dt>
                <dd className="grid gap-2">
                  <p className="small">{p.name} can't see what is marked here.</p>
                  <p className="err-text empty:hidden" role="alert">{claimErr}</p>
                  <ul className="wish">{p.wishlist.map((w) => (
                    <li key={w.id} className="flex-wrap">
                      <div className="flex-1 min-w-[min(100%,11rem)] [overflow-wrap:anywhere]">
                        <div className="font-semibold">{w.link ? <a href={w.link} target="_blank" rel="noopener noreferrer">{w.title}</a> : w.title}</div>
                        {w.link && linkHost(w.link) && <div className="small">Goes to {linkHost(w.link)}</div>}
                        {w.notes && <div className="small">{w.notes}</div>}
                      </div>
                      {w.price != null && <span className="tabular-nums whitespace-nowrap">{inr(w.price)}</span>}
                      {w.buyingByMe ? (
                        <Button type="button" variant="secondary" size="sm" className="shadow-[inset_0_0_0_3px_var(--color-mint-deep),0_var(--edge)_0_0_var(--color-edge)]" aria-label={`I'm gifting ${w.title}`} aria-pressed={true} disabled={claimingId === w.id} onClick={() => claim(w)}>You're gifting this</Button>
                      ) : w.claimed ? (
                        <Badge variant="mint">Being gifted</Badge>
                      ) : (
                        <Button type="button" variant="secondary" size="sm" aria-label={`I'm gifting ${w.title}`} aria-pressed={false} disabled={claimingId === w.id} onClick={() => claim(w)}>I'm gifting this</Button>
                      )}
                    </li>))}</ul></dd></div>
            )}
          </dl>
        </GiftTag>
      </DialogContent>
    </Dialog>
  );
}
