import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { api, ApiError, COUNTRY, type Country, hasLink, loadTrouble, fmtDate, inr } from "../api";
import { daysUntil } from "../components/Countdown";
import { GiftTag } from "../components/GiftTag";
import { sendBy, todayIn } from "../lib/dates";
import { linkHost } from "../lib/utils";
import type { TabProps } from "./Group";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Alert } from "@/components/ui/alert";
import { Dialog, DialogContent, DialogFooter, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

type Item = { id: string; title: string; link: string | null; price: number | null; notes: string; claimed: boolean; buyingByMe: boolean };
type GiftState = "not_sent" | "sent" | "received" | "confirmed";
type Data = { giftee: null; reason: "giftee_left" } | {
  handedOn: boolean;
  giftee: { id: string; name: string; team: string | null; country: Country | null; card: { about: string; allergies: string; pleaseNo: string; address: string | null; phone: string | null }; wishlist: Item[] };
  gift: { state: GiftState; sentAt: string | null; hintOnSend: string | null; receivedAt: string | null; receivedNote: string | null; overdue: boolean };
};

const TABS = [["read", "Read first"], ["wish", "Wishlist"], ["ship", "Send it"]] as const;
type Tab = (typeof TABS)[number][0];
const STEPS: [GiftState, string][] = [["not_sent", "Not sent"], ["sent", "Sent"], ["received", "Received"], ["confirmed", "Confirmed"]];

export function Giftee({ group }: TabProps) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [tab, setTab] = useState<Tab>("read");
  const [sheetOpen, setSheetOpen] = useState(false);
  const [claimErr, setClaimErr] = useState("");
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const [copiedPhone, setCopiedPhone] = useState("");
  const load = () => { setError(null); setCopiedPhone(""); api<Data>("POST", `/api/groups/${group.id}/giftee`).then(setData, setError); };
  useEffect(load, [group.id]);

  if (error?.status === 404)
    return (
      <Card asChild className="grid gap-3 d:max-w-[62ch]"><section>
        <h1 className="text-xl max-w-none">You're not in this draw</h1>
        <p className="muted">You sat this one out, so you have no giftee. You can still follow along with the group.</p>
      </section></Card>
    );
  if (error)
    return (
      <Alert variant="error" role="alert" className="d:max-w-[62ch]">
        <h1 className="text-xl max-w-none">We couldn't load your giftee</h1>
        <p className="muted">Your match is safe. {loadTrouble(error)}</p>
        <Button type="button" onClick={load}>Try again</Button>
      </Alert>
    );
  if (data?.giftee === null)
    return (
      <Card asChild className="grid gap-3 d:max-w-[62ch]"><section>
        <h1 className="text-xl max-w-none">Your giftee left the group</h1>
        <p className="muted">The person you were giving to left the group. You don't need to get a gift.</p>
      </section></Card>
    );
  if (!data)
    return (
      <div className="grid gap-4" aria-busy="true" role="status">
        <span className="sr-only">Loading your giftee…</span>
        <Skeleton className="h-[180px] rounded-card" />
        <Skeleton className="h-12" />
        <Skeleton className="h-[240px] rounded-card" />
      </div>
    );

  const { giftee: g, gift } = data;
  const date = fmtDate(group.exchangeDate);
  const remote = group.groupType === "remote";
  const unsent = gift.state === "not_sent";
  const groupToday = todayIn(group.timezone);
  // Remote: the send-by date until it's sent, then exchange day, both on the group's calendar.
  const left = remote ? daysUntil(unsent ? sendBy(group.exchangeDate) : group.exchangeDate, new Date(`${groupToday}T00:00:00`)) : daysUntil(group.exchangeDate);
  const days = Math.max(0, left);
  const what = `${days === 1 ? "day" : "days"} ${!remote ? "left" : unsent ? "left to send" : "until gifts are opened"}`;
  const count = (
    <div className="grid gap-2">
      {remote && days === 0 ? <div className="count" role="timer"><strong className="font-semibold text-2xl leading-tight tracking-(--tracking-display)">{unsent ? "Send it now" : "Gifts are open"}</strong></div> : (
        <div className="count" role="timer" aria-label={days === 0 ? "Today is the day" : `${days} ${what}`}>
          <b>{days}</b><span>{what}</span>
        </div>
      )}
      {remote && unsent && <p className="small text-center">{left < 0 ? "The send-by date was" : "Send by"} {fmtDate(sendBy(group.exchangeDate))}</p>}
    </div>
  );
  // A hint sent before exchange day reaches the giftee only then.
  const hintLater = !!group.hintsAt && group.drawState !== "revealed" && Date.now() < Date.parse(group.hintsAt);
  const sendBtn = (cls: string) => gift.state === "not_sent" && (
    <Button className={cls} type="button" onClick={() => setSheetOpen(true)}>Mark as sent</Button>
  );
  const pick = (t: Tab) => { setTab(t); document.getElementById(`tab-${t}`)?.focus(); };
  const keys = (e: KeyboardEvent) => {
    const i = TABS.findIndex(([k]) => k === tab);
    const to = e.key === "Home" ? 0 : e.key === "End" ? TABS.length - 1
      : e.key === "ArrowRight" ? (i + 1) % TABS.length : e.key === "ArrowLeft" ? (i + TABS.length - 1) % TABS.length : -1;
    if (to < 0) return;
    e.preventDefault();
    pick(TABS[to][0]);
  };
  const claim = async (w: Item) => {
    setClaimErr("");
    setClaimingId(w.id);
    try {
      if (w.buyingByMe) await api("DELETE", `/api/groups/${group.id}/claims/${w.id}`);
      else await api("POST", `/api/groups/${group.id}/claims`, { itemId: w.id });
      setData({ ...data, giftee: { ...g, wishlist: g.wishlist.map((x) => (x.id === w.id ? { ...x, buyingByMe: !w.buyingByMe, claimed: !w.buyingByMe } : x)) } });
    } catch (e) {
      if (e instanceof ApiError && e.code === "already_claimed") {
        setClaimErr("Someone else is already gifting this item.");
        setData({ ...data, giftee: { ...g, wishlist: g.wishlist.map((x) => (x.id === w.id ? { ...x, claimed: true, buyingByMe: false } : x)) } });
      } else {
        setClaimErr("That didn't save. Try again."); // the toggle stays as it was; the server is the truth
      }
    } finally {
      setClaimingId(null);
    }
  };
  const step = STEPS.findIndex(([s]) => s === gift.state);
  const phone = g.card.phone?.trim() || "";
  const copyPhone = () =>
    navigator.clipboard.writeText(phone).then(
      () => setCopiedPhone("Copied"),
      () => setCopiedPhone("Couldn't copy. Select the number instead."),
    );

  return (
    <>
    {data.handedOn && (
      <Alert variant="notice" role="status">
        <p className="[overflow-wrap:anywhere]">Your giftee left the group, so you're now giving to {g.name}.</p>
      </Alert>
    )}
    <div className="gwrap">
      <GiftTag className="ghero" aria-label={`Gift tag for ${g.name}`}>
        <span className="small">You're Secret Santa for</span>
        <h1 className="text-3xl [overflow-wrap:anywhere]">To: {g.name}</h1>
        {g.team && <p className="small [overflow-wrap:anywhere]">Team: {g.team}</p>}
        <p className="small">Don't open until {date}</p>
        <div className="only-m mt-2">{count}</div>
      </GiftTag>
      <GiftTag variant="still" className="gside" aria-label="Countdown">
        {count}
        {sendBtn("")}
        <p className="small text-center empty:hidden" role="status">{gift.state !== "not_sent" ? "Marked as sent." : ""}</p>
      </GiftTag>
      <div className="gtabs" role="tablist" aria-label={`About ${g.name}`} onKeyDown={keys}>
        {TABS.map(([k, label]) => (
          <button key={k} id={`tab-${k}`} type="button" role="tab" aria-selected={tab === k} aria-controls="gpanel" tabIndex={tab === k ? 0 : -1} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      <Card id="gpanel" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={0} className="gpanel grid gap-6">
        {tab === "read" && (
          <>
            {(g.card.allergies || g.card.pleaseNo) && (
              <section className="callout" aria-labelledby="rbyb">
                <h2 id="rbyb" className="text-lg">Read before you buy</h2>
                <dl>
                  {g.card.allergies && <div><dt>Allergies</dt><dd>{g.card.allergies}</dd></div>}
                  {g.card.pleaseNo && <div><dt>Please no</dt><dd>{g.card.pleaseNo}</dd></div>}
                </dl>
              </section>
            )}
            <section className="grid gap-2"><h2>About {g.name}</h2><p className="measure [overflow-wrap:anywhere]">{g.card.about || <span className="muted">{g.name} hasn't written anything yet.</span>}</p></section>
            <section className="grid gap-2"><h2>Budget and house rules</h2>
              <p><strong>{inr(group.budgetMin)} to {inr(group.budgetMax)}</strong></p>
              {group.houseRules && <p className="muted measure [overflow-wrap:anywhere]">{group.houseRules}</p>}
            </section>
            <section className="grid gap-2"><h2>Where to send it</h2>
              <p className="[overflow-wrap:anywhere] whitespace-pre-line">{g.card.address || (remote && group.drawState !== "revealed"
                ? <span className="block measure">{phone ? "No address yet." : "No address or phone number yet."} The organizer can see who's missing one and can remind them, so you don't need to ask.</span>
                : <span className="muted">No address given.{!remote && " Hand it over on the day."}</span>)}{g.country && <span className="block">{COUNTRY[g.country]}</span>}</p>
              {phone ? (
                <div className="grid gap-1.5 justify-items-start">
                  <p className="text-sm text-muted">Phone</p>
                  <div className="flex flex-wrap items-center gap-3">
                    <span className="font-medium tabular-nums [overflow-wrap:anywhere]">{phone}</span>
                    <Button type="button" variant="secondary" size="sm" onClick={copyPhone} aria-label={`Copy ${g.name}'s phone number`}>Copy phone</Button>
                    <span className="small" role="status">{copiedPhone}</span>
                  </div>
                </div>
              ) : g.card.address && remote && group.drawState !== "revealed" ? (
                <p className="measure">No phone number yet. The organizer can see who's missing one and can remind them, so you don't need to ask.</p>
              ) : null}
              {(g.card.address || phone) && !group.openCards && (
                <p className="small">Keep {g.card.address && phone ? "these details" : g.card.address ? "this address" : "this phone number"} to yourself.</p>
              )}
            </section>
          </>
        )}
        {tab === "wish" && (
          <section className="grid gap-2">
            <h2>{g.name}'s wishlist</h2>
            <p className="small">{g.name} can't see what you mark.</p>
            {g.wishlist.some((w) => w.link) && <p className="small">Links open the site directly, and the site or whoever made the link may see that someone visited. To stay secret, search for the item instead.</p>}
            <p className="err-text empty:hidden" role="alert">{claimErr}</p>
            {g.wishlist.length ? (
              <ul className="rows">
                {g.wishlist.map((w) => (
                  <li key={w.id} className="row">
                    <div className="min-w-0">
                      <div className="font-semibold [overflow-wrap:anywhere]">{w.link ? <a href={w.link} target="_blank" rel="noopener noreferrer">{w.title}</a> : w.title}</div>
                      {w.link && linkHost(w.link) && <div className="small [overflow-wrap:anywhere]">Goes to {linkHost(w.link)}</div>}
                      {w.price != null && <div className="small">{inr(w.price)}</div>}
                      {w.notes && <div className="small [overflow-wrap:anywhere]">{w.notes}</div>}
                    </div>
                    {!w.buyingByMe && w.claimed ? (
                      <Badge variant="mint">Being gifted</Badge>
                    ) : (
                      <Button type="button" variant="secondary" size="sm" className={w.buyingByMe ? "shadow-[inset_0_0_0_3px_var(--color-mint-deep),0_var(--edge)_0_0_var(--color-edge)]" : undefined} aria-label={`I'm buying ${w.title}`} aria-pressed={w.buyingByMe} disabled={claimingId === w.id} onClick={() => claim(w)}>
                        {w.buyingByMe ? "You're buying this" : "I'm buying this"}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className="muted">{g.name} hasn't added any ideas yet. The Read first tab may help.</p>}
          </section>
        )}
        {tab === "ship" && (
          <>
            <section className="grid gap-3"><h2>Gift status</h2>
              {gift.overdue && !gift.receivedAt && (
                <div className="late" role="status"><strong>Your gift is running late</strong>
                  <span>{g.name} hasn't marked it received{remote ? `, and gifts ${groupToday > group.exchangeDate ? "were" : "are"} opened on` : " and the swap is"} {date}. If it's on its way, mark it sent so the group knows.</span></div>
              )}
              <ol className="track" aria-label="Gift status">
                {STEPS.map(([s, label], i) => (
                  <li key={s} className={i < step ? "done" : i === step ? "now" : ""} aria-current={i === step ? "step" : undefined}>
                    <span className="m" aria-hidden="true">{i < step ? "✓" : i + 1}</span>{label}
                  </li>
                ))}
              </ol>
              {gift.hintOnSend && <p className="hintnote">Your hint: {gift.hintOnSend}</p>}
              {gift.receivedNote && <p className="hintnote">A thank-you from {g.name}: {gift.receivedNote}</p>}
              {gift.state === "sent" && <p className="small">{g.name} {gift.hintOnSend && hintLater ? `sees your hint on ${date}, and confirms when the gift arrives.` : "confirms when it arrives."}</p>}
            </section>
            {sendBtn("only-m")}
          </>
        )}
      </Card>
      <SentSheet open={sheetOpen} setOpen={setSheetOpen} gid={group.id} code={group.code} name={g.name} hintOn={hintLater ? date : undefined} onSent={load} />
    </div>
    </>
  );
}

function SentSheet({ open, setOpen, gid, code, name, hintOn, onSent }: { open: boolean; setOpen: (o: boolean) => void; gid: string; code: string; name: string; hintOn?: string; onSent: () => void }) {
  const [checks, setChecks] = useState<Record<string, boolean>>({});
  const ticks = Object.values(checks).filter(Boolean).length;
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bad = hasLink(hint);
  const sent = useRef(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api("POST", `/api/groups/${gid}/sent`, hint.trim() ? { hint: hint.trim() } : {});
      sent.current = true;
      setOpen(false);
      onSent();
    } catch (err) {
      if (err instanceof ApiError && err.code === "already_sent") { sent.current = true; setOpen(false); onSent(); setBusy(false); return; }
      setError(err instanceof ApiError && err.code === "invalid_input" ? "Hints are up to 280 characters, with no links." : "That didn't go through. Try again.");
    }
    setBusy(false);
  };
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogContent aria-describedby={undefined} onCloseAutoFocus={(e) => {
        // The trigger button is gone once it's sent; land on the panel instead of the page top.
        if (sent.current) { e.preventDefault(); sent.current = false; document.getElementById("gpanel")?.focus(); }
      }}>
        <DialogTitle>Before you mark it sent</DialogTitle>
        <form className="grid gap-4" onSubmit={submit}>
          <fieldset className="grid gap-1 border-0 p-0 m-0">
            <legend className="small mb-2">Keep your name off the parcel</legend>
            {[
              ["note", "Remove your name from the gift note"],
              ["msg", "Turn off your name in the Amazon/Flipkart gift message"],
              ["code", <>Use the group code <strong className="font-outlier">{code}</strong> instead of your return address</>],
            ].map(([k, label]) => (
              <Label key={k as string} className="flex gap-3 items-start min-h-11 cursor-pointer text-base text-ink">
                <Checkbox checked={!!checks[k as string]} onCheckedChange={(c) => setChecks((m) => ({ ...m, [k as string]: c === true }))} />
                <span>{label}</span>
              </Label>
            ))}
          </fieldset>
          <div className="grid gap-1 min-w-0"><Label htmlFor="hint">Add a hint for {name} (optional)</Label>
            <Textarea id="hint" maxLength={280} value={hint} onChange={(e) => setHint(e.currentTarget.value)} aria-describedby="hint-help" aria-invalid={bad} />
            <p id="hint-help" className="text-sm text-muted">{hint.length} of 280. Text only, no links.{hintOn && ` ${name} sees this on ${hintOn}.`}</p>
            {bad && <span className="err-text" role="alert">Hints can't have links.</span>}
          </div>
          {error && <p className="err-text" role="alert">{error}</p>}
          {ticks < 3 && <p id="sent-why" className="text-sm text-muted">Tick all three to continue.</p>}
          <DialogFooter>
            <Button variant="secondary" type="button" onClick={() => setOpen(false)}>Not yet</Button>
            <Button type="submit" aria-describedby={ticks < 3 ? "sent-why" : undefined} disabled={ticks < 3 || bad || busy}>{busy ? "Marking…" : "Mark as sent"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
