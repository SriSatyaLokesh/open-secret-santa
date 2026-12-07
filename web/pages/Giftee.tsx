import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent, type RefObject } from "react";
import { api, ApiError, fmtDate, inr } from "../api";
import { daysUntil } from "../components/Countdown";
import { GiftTag } from "../components/GiftTag";
import type { TabProps } from "./Group";

type Item = { id: string; title: string; link: string | null; price: number | null; notes: string; buyingByMe: boolean };
type GiftState = "not_sent" | "sent" | "received" | "confirmed";
type Data = {
  giftee: { id: string; name: string; card: { about: string; allergies: string; pleaseNo: string; address: string | null }; wishlist: Item[] };
  gift: { state: GiftState; sentAt: string | null; hintOnSend: string | null; receivedAt: string | null; receivedNote: string | null; overdue: boolean };
};

const TABS = [["read", "Read first"], ["wish", "Wishlist"], ["ship", "Send it"]] as const;
type Tab = (typeof TABS)[number][0];
const STEPS: [GiftState, string][] = [["not_sent", "Not sent"], ["sent", "Sent"], ["received", "Received"], ["confirmed", "Confirmed"]];
const LINK = /https?:\/\/|www\./i; // same rule the server applies

export function Giftee({ group }: TabProps) {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const [tab, setTab] = useState<Tab>("read");
  const sheet = useRef<HTMLDialogElement>(null);
  const load = () => { setError(null); api<Data>("GET", `/api/groups/${group.id}/giftee`).then(setData, setError); };
  useEffect(load, [group.id]);

  if (error?.status === 404)
    return (
      <section className="card grid gap-3 d:max-w-[62ch]">
        <h1 className="text-xl max-w-none">You're not in this draw</h1>
        <p className="muted">You sat this one out, so you have no giftee. You can still follow along with the group.</p>
      </section>
    );
  if (error)
    return (
      <section className="card errbox d:max-w-[62ch]" role="alert">
        <h1 className="text-xl max-w-none">We couldn't load your giftee</h1>
        <p className="muted">Your match is safe. The page just didn't get through. Check your connection and try again.</p>
        <button className="btn btn--primary" type="button" onClick={load}>Try again</button>
      </section>
    );
  if (!data)
    return (
      <div className="grid gap-4" aria-busy="true" aria-label="Loading your giftee">
        <div className="skel h-[180px] rounded-card" />
        <div className="skel h-12" />
        <div className="skel h-[240px] rounded-card" />
      </div>
    );

  const { giftee: g, gift } = data;
  const date = fmtDate(group.exchangeDate);
  const days = Math.max(0, daysUntil(group.exchangeDate));
  const count = (
    <div className="count" role="timer" aria-label={days === 0 ? "Today is the day" : `${days} ${days === 1 ? "day" : "days"} left`}>
      <b>{days}</b><span>{days === 1 ? "day" : "days"} left</span><span className="count__date">Don't open until {date}</span>
    </div>
  );
  const sendBtn = (cls: string) => gift.state === "not_sent" && (
    <button className={`btn btn--primary ${cls}`} type="button" onClick={() => sheet.current?.showModal()}>Mark as sent</button>
  );
  const pick = (t: Tab) => { setTab(t); document.getElementById(`tab-${t}`)?.focus(); };
  const keys = (e: KeyboardEvent) => {
    const i = TABS.findIndex(([k]) => k === tab);
    const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (d) pick(TABS[(i + d + TABS.length) % TABS.length][0]);
  };
  const claim = async (w: Item) => {
    try {
      if (w.buyingByMe) await api("DELETE", `/api/groups/${group.id}/claims/${w.id}`);
      else await api("POST", `/api/groups/${group.id}/claims`, { itemId: w.id });
      setData({ ...data, giftee: { ...g, wishlist: g.wishlist.map((x) => (x.id === w.id ? { ...x, buyingByMe: !x.buyingByMe } : x)) } });
    } catch { /* leave the toggle as it was; the server is the truth */ }
  };
  const step = STEPS.findIndex(([s]) => s === gift.state);

  return (
    <div className="gwrap">
      <GiftTag className="ghero" aria-label={`Gift tag for ${g.name}`}>
        <span className="small">You're Secret Santa for</span>
        <h1 className="text-3xl [overflow-wrap:anywhere]">To: {g.name}</h1>
        <p className="small">Don't open until {date}</p>
        <div className="only-m mt-2">{count}</div>
      </GiftTag>
      <GiftTag variant="still" className="gside" aria-label="Countdown">
        {count}
        {sendBtn("")}
        {gift.state !== "not_sent" && <p className="small text-center">Marked as sent.</p>}
      </GiftTag>
      <div className="gtabs" role="tablist" aria-label={`About ${g.name}`} onKeyDown={keys}>
        {TABS.map(([k, label]) => (
          <button key={k} id={`tab-${k}`} type="button" role="tab" aria-selected={tab === k} aria-controls="gpanel" tabIndex={tab === k ? 0 : -1} onClick={() => setTab(k)}>{label}</button>
        ))}
      </div>
      <div id="gpanel" role="tabpanel" aria-labelledby={`tab-${tab}`} tabIndex={0} className="card gpanel grid gap-6">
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
              <p className="[overflow-wrap:anywhere] whitespace-pre-line">{g.card.address || <span className="muted">No address given. Hand it over on the day.</span>}</p>
              {g.card.address && <p className="small">Only you can see this address.</p>}
            </section>
          </>
        )}
        {tab === "wish" && (
          <section className="grid gap-2">
            <h2>{g.name}'s wishlist</h2>
            <p className="small">{g.name} can't see what you mark.</p>
            {g.wishlist.length ? (
              <ul className="rows">
                {g.wishlist.map((w) => (
                  <li key={w.id} className="row">
                    <div className="min-w-0">
                      <div className="font-semibold [overflow-wrap:anywhere]">{w.link ? <a href={w.link} target="_blank" rel="noopener noreferrer">{w.title}</a> : w.title}</div>
                      {w.price != null && <div className="small">{inr(w.price)}</div>}
                      {w.notes && <div className="small [overflow-wrap:anywhere]">{w.notes}</div>}
                    </div>
                    <button type="button" className={`btn btn--small ${w.buyingByMe ? "btn--mint" : ""}`} aria-pressed={w.buyingByMe} onClick={() => claim(w)}>
                      {w.buyingByMe ? "You're buying this" : "I'm buying this"}
                    </button>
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
                  <span>{g.name} hasn't marked it received and the swap is {date}. If it's on its way, mark it sent so the group knows.</span></div>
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
              {gift.state === "sent" && <p className="small">{g.name} confirms when it arrives.</p>}
            </section>
            {sendBtn("only-m")}
          </>
        )}
      </div>
      <SentSheet sheet={sheet} gid={group.id} code={group.code} name={g.name} onSent={load} />
    </div>
  );
}

function SentSheet({ sheet, gid, code, name, onSent }: { sheet: RefObject<HTMLDialogElement | null>; gid: string; code: string; name: string; onSent: () => void }) {
  const [ticks, setTicks] = useState(0);
  const [hint, setHint] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bad = LINK.test(hint);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api("POST", `/api/groups/${gid}/sent`, hint.trim() ? { hint: hint.trim() } : {});
      sheet.current?.close();
      onSent();
    } catch (err) {
      if (err instanceof ApiError && err.code === "already_sent") { sheet.current?.close(); onSent(); setBusy(false); return; }
      setError(err instanceof ApiError && err.code === "invalid_input" ? "Hints are up to 280 characters, with no links." : "That didn't go through. Try again.");
    }
    setBusy(false);
  };
  return (
    <dialog ref={sheet} className="sheet" aria-labelledby="sheet-h">
      <form className="grid gap-4" onSubmit={submit} onChange={(e) => setTicks(e.currentTarget.querySelectorAll(".ck:checked").length)}>
        <h2 id="sheet-h" className="text-xl">Before you mark it sent</h2>
        <fieldset className="grid gap-1 border-0 p-0 m-0">
          <legend className="small mb-2">Keep your name off the parcel</legend>
          <label className="check"><input type="checkbox" className="ck" /><span>Remove your name from the gift note</span></label>
          <label className="check"><input type="checkbox" className="ck" /><span>Turn off your name in the Amazon/Flipkart gift message</span></label>
          <label className="check"><input type="checkbox" className="ck" /><span>Use the group code <strong className="font-outlier">{code}</strong> instead of your return address</span></label>
        </fieldset>
        <div className="field"><label htmlFor="hint">Add a hint for {name} (optional)</label>
          <textarea id="hint" maxLength={280} value={hint} onChange={(e) => setHint(e.currentTarget.value)} aria-describedby="hint-help" aria-invalid={bad} />
          <span id="hint-help" className="help">{hint.length} of 280. Text only, no links.</span>
          {bad && <span className="err-text" role="alert">Hints can't have links.</span>}
        </div>
        {error && <p className="err-text" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-3 justify-end">
          <button className="btn" type="button" onClick={() => sheet.current?.close()}>Not yet</button>
          <button className="btn btn--primary" type="submit" disabled={ticks < 3 || bad || busy}>{busy ? "Marking…" : "Mark as sent"}</button>
        </div>
      </form>
    </dialog>
  );
}
