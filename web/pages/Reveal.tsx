import { useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError, fmtDate, hasLink, loadTrouble } from "../api";
import { burst } from "../lib/burst";
import { plannedAt } from "../lib/dates";
import { GiftTag } from "../components/GiftTag";
import { RevealCards } from "../components/RevealCards";
import { GroupShell } from "../components/GroupShell";
import { useGroupTheme } from "../components/ThemePicker";
import { GroupName, GroupTabs, useGroupHead, type Group as FullGroup } from "./Group";
import type { Pair } from "../lib/revealCards";
import { Gift as GiftIcon } from "lucide-react";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";

type Group = Pick<FullGroup, "id" | "name" | "revealAt" | "timezone" | "drawState" | "role" | "revealMode" | "theme" | "groupType" | "revealDate" | "graceDays" | "guessed">;
type Santa = { id: string; name: string } | null;
type Detective = { name: string; guesses: number };
type Gift = { receivedAt: string | null; thanked: boolean };
type WishlistGifter = { itemId: string; title: string; gifter: { id: string; name: string } | null };
/** sealed: not revealed yet. none: no envelope for this person (no match, or not drawn). */
type Data = { group: Group; santa: Santa | "sealed" | "none" | "hidden-group" | "hidden-santa"; wall: Pair[] | null; board: Detective[] | null; gift: Gift | null; optIn: boolean; wishlistGifters: WishlistGifter[] | null };

const or409 = <T,>(p: Promise<T>, v: T) => p.catch((e: ApiError) => { if (e.status === 409 || e.status === 404) return v; throw e; });

function toGo(at: number) {
  const ms = Math.max(0, at - Date.now());
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5);
  return ms ? `${d} ${d === 1 ? "day" : "days"}, ${h} ${h === 1 ? "hour" : "hours"} left` : "Any moment now";
}

export default function Reveal() {
  const { id: raw = "" } = useParams();
  const id = encodeURIComponent(raw);
  const url = `/api/groups/${id}`;
  const [data, setData] = useState<Data | null>(null);
  const [head, setHead] = useState<Group | null>(null); // the group alone, so the tabs show before the rest loads
  const [failed, setFailed] = useState<unknown>(false);
  const [opened, setOpened] = useState(false);
  const theme = useGroupTheme(head?.id === raw ? head.theme : undefined, id);
  const shown = useGroupHead(head, id, !!failed && !head);
  const [, tick] = useState(0);
  const nameRef = useRef<HTMLHeadingElement>(null);

  // quiet: the timed refresh keeps what is on screen if it fails, and tries again next tick.
  const load = (quiet?: boolean) => {
    if (!quiet) setFailed(false);
    const g = api<Group>("GET", url);
    g.then(setHead, () => {});
    Promise.all([
      g,
      api<{ santa: Santa; hidden?: "group" | "santa" }>("GET", `${url}/my-santa`).then((r) => (r.hidden ? (`hidden-${r.hidden}` as const) : r.santa), (e: ApiError) => {
        if (e.code === "not_revealed") return "sealed" as const;
        if (e.status === 404) return "none" as const;
        throw e;
      }),
      or409(api<{ detectives: Detective[] }>("GET", `${url}/leaderboard`).then((r) => r.detectives), null),
      or409(api<Gift>("GET", `${url}/my-gift`), null),
      api<{ leaderboardOptIn: boolean }>("GET", `${url}/me`),
      g.then((x) => (x.revealMode === "party" ? or409(api<{ pairs: Pair[] | null }>("GET", `${url}/reveal-wall`).then((r) => r.pairs), null) : null), () => null),
      or409(api<{ items: WishlistGifter[] }>("GET", `${url}/my-wishlist-gifters`).then((r) => r.items), null),
    ]).then(([group, santa, board, gift, me, wall, wishlistGifters]) => setData({ group, santa, wall, board, gift, optIn: me.leaderboardOptIn, wishlistGifters }), (e) => { if (!quiet) setFailed(e); });
  };
  useEffect(() => load(), [url]);
  // Each minute: redraw the countdown, and once the planned moment has passed, ask again so the envelope can open.
  useEffect(() => {
    const t = setInterval(() => {
      tick((n) => n + 1);
      if (data?.santa === "sealed" && Date.now() >= plannedAt(data.group)) load(true);
    }, 60_000);
    return () => clearInterval(t);
  }, [data]);
  const stopBurst = useRef<() => void>(undefined);
  useEffect(() => () => stopBurst.current?.(), [url]);
  useEffect(() => { if (opened) nameRef.current?.focus(); }, [opened]);
  useEffect(() => { document.title = `Reveal${data ? ` · ${data.group.name}` : ""} · Secret Santa`; }, [data?.group.name]);
  // When the sealed envelope opens by itself, move focus to its heading so the change is heard.
  const wasSealed = useRef(false);
  useEffect(() => {
    if (data?.santa === "sealed") wasSealed.current = true;
    else if (wasSealed.current && data && (typeof data.santa === "object" || data.santa === "hidden-group" || data.santa === "hidden-santa")) { wasSealed.current = false; document.getElementById("env-h")?.focus(); }
  }, [data]);

  const shell = (body: ReactNode) => (
    <GroupShell theme={theme} full name={shown && <GroupName group={{ ...shown, id }} />} nav={shown && <GroupTabs group={{ ...shown, id }} current="reveal" />}>
      {/* A 720px column, except the reveal wall, which takes the full width. */}
      <div className="grid gap-6 w-full min-w-0 *:w-full *:max-w-[720px] [&>.wall]:max-w-none">{body}</div>
    </GroupShell>
  );

  if (failed)
    return shell(
      <Alert variant="error" role="alert">
        <h1>We couldn't load your reveal</h1>
        <p className="lede">{loadTrouble(failed)} Your Santa is safe.</p>
        <Button type="button" onClick={() => load()}>Try again</Button>
      </Alert>,
    );

  if (!data)
    return shell(
      <div className="grid gap-6" aria-busy="true" role="status">
        <span className="sr-only">Loading your reveal…</span>
        <Skeleton className="h-[190px] rounded-card" />
        <Skeleton className="h-28 rounded-card" />
      </div>,
    );

  const { group, santa } = data;

  if (santa === "none")
    return shell(
      <>
      <Card asChild className="grid gap-3"><section>
        <h1>There's no envelope for you here</h1>
        <p className="lede">Envelopes go to everyone in the draw once names are drawn.</p>
      </section></Card>
      {group.revealMode === "party" && group.drawState === "revealed" && <RevealCards pairs={data.wall} />}
      {group.drawState === "revealed" && <WishlistGifters items={data.wishlistGifters} />}
      </>,
    );

  if (santa === "sealed") {
    const when = new Date(group.revealAt).toLocaleString("en-IN", { weekday: "long", day: "numeric", month: "long", hour: "numeric", minute: "2-digit", timeZone: group.timezone, timeZoneName: "short" });
    const remote = group.groupType === "remote", admin = group.role === "admin", none = group.revealMode === "none";
    const waiting = remote && !none && Date.now() >= plannedAt(group); // the planned moment passed and nobody approved
    const at = new Date(group.revealAt), timeZone = group.timezone;
    const auto = `it opens by itself on ${at.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone })} at ${at.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone })}, ${timeZone.replace(/_/g, " ")} time.`;
    return shell(
      <div className="env">
        <h1 className="tabular-nums">{waiting && Date.now() < Date.parse(group.revealAt) ? `Waiting for ${admin ? "an admin" : "the organizer"}` : toGo(none ? Date.parse(group.revealAt) : plannedAt(group))}</h1>
        <p>{none ? "This group doesn't reveal Santas. Only a correct guess shows yours."
          : !remote ? `Your Santa's name is sealed until ${when}.`
          : !waiting ? `Planned for ${fmtDate(group.revealDate!)}, once the organizer approves.`
          : admin ? `You can reveal everyone's Santa from the Overview. If no admin does, ${auto}`
          : `If they don't reveal it, ${auto}`}</p>
        {group.guessed && <p className="font-semibold tabular-nums">{group.guessed.found} of {group.guessed.total} have guessed their Santa</p>}
        {waiting && admin && <Button asChild><Link to={`/g/${id}/admin`}>Go to the Overview</Link></Button>}
      </div>,
    );
  }

  if (santa === "hidden-group" || santa === "hidden-santa")
    return shell(
      <>
      <Card asChild className="grid gap-3"><section>
        <h1 id="env-h" tabIndex={-1}>{santa === "hidden-group" ? "This group doesn't reveal Santas" : "Your Santa is staying secret."}</h1>
        {santa === "hidden-group" && <p className="lede">Only a correct guess shows yours.</p>}
        {data.wall === null && group.revealMode === "party" && group.drawState === "revealed" && <p className="lede">Some Santas are staying secret, so everyone sees only their own.</p>}
      </section></Card>
      <WishlistGifters items={data.wishlistGifters} />
      <div className="grid gap-6 d:grid-cols-2 items-start">
        <ThankYou url={url} santa="your Santa" gift={data.gift} />
        <Leaderboard url={url} board={data.board} optIn={data.optIn} reload={() => load()} />
      </div>
      </>,
    );

  if (santa === null)
    return shell(
      <Card asChild className="grid gap-3"><section>
        <h1>There's no name to reveal this year</h1>
        <p className="lede">Your Santa is no longer in the group.</p>
      </section></Card>,
    );

  if (!opened)
    return shell(
      <div className="env">
        <h1 id="env-h" tabIndex={-1}>Your Santa has something to tell you</h1>
        <p>{group.revealMode === "party" ? "Open it when you're ready." : "Open it when you're ready. Nobody else can see this."}</p>
        <Button type="button" onClick={(e) => { stopBurst.current = burst(theme ?? "hum", e.currentTarget.parentElement!); setOpened(true); }}>Open it</Button>
      </div>,
    );

  return shell(
    <>
      <div>
        <div className="env env--open" aria-hidden="true"><span className="small text-ink justify-self-start">Opened</span></div>
        {/* The tag swings out of the envelope; under reduced motion it simply appears (styles.css). */}
        <GiftTag variant="swing" className="gift-tag--coral @container relative z-1 -mt-6 text-center justify-items-center gap-2 d:px-16">
          <p id="santa-was">Your Santa was</p>
          <h1 ref={nameRef} tabIndex={-1} className="big" style={{ "--chars": Math.max(...santa.name.split(/[\s-]+/).map((w) => w.length)) } as CSSProperties} aria-describedby="santa-was">{santa.name}</h1>
        </GiftTag>
      </div>
      {group.revealMode === "party" && group.drawState === "revealed" && <RevealCards pairs={data.wall} />}
      <WishlistGifters items={data.wishlistGifters} />
      <div className="grid gap-6 d:grid-cols-2 items-start">
        <ThankYou url={url} santa={santa.name} gift={data.gift} />
        <Leaderboard url={url} board={data.board} optIn={data.optIn} reload={() => load()} />
      </div>
    </>,
  );
}

function WishlistGifters({ items }: { items: WishlistGifter[] | null }) {
  if (!items || items.length === 0) return null;
  return (
    <Card asChild className="grid gap-3"><section aria-labelledby="wg-h">
      <div className="grid gap-1">
        <h2 id="wg-h" className="inline-flex items-center gap-2"><GiftIcon size={20} aria-hidden="true" />Your wishlist gifters</h2>
        <p className="small">People who picked items from your wishlist. Only you can see this.</p>
      </div>
      <ul className="grid list-none m-0 p-0">
        {items.map((w) => (
          <li key={w.itemId} className="flex flex-wrap items-center justify-between gap-3 py-2.5 border-t border-rule first:border-t-0">
            <span className="font-semibold [overflow-wrap:anywhere]">{w.title}</span>
            <Badge variant="mint">{w.gifter ? w.gifter.name : "Staying secret"}</Badge>
          </li>
        ))}
      </ul>
    </section></Card>
  );
}

/** One thank-you per gift, carried by POST /received: it marks the gift received if it isn't yet,
 *  and after that stores the note only if none was written. */
function ThankYou({ url, santa, gift }: { url: string; santa: string; gift: Gift | null }) {
  const [state, setState] = useState<"idle" | "busy" | "thanked">("idle");
  const [justReceived, setJustReceived] = useState(false);
  const [err, setErr] = useState("");
  if (!gift) return null;
  if (state === "thanked" || gift.thanked)
    return <Card asChild><section><p className="text-mint-deep" role="status">Thank-you sent to {santa}.</p></section></Card>;
  const received = !!gift.receivedAt || justReceived;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget).get("note")).trim();
    if (hasLink(note)) return setErr("Links are not allowed. Text only.");
    if (received && !note) return setErr("Write a few words first.");
    setState("busy");
    api("POST", `${url}/received`, note ? { note } : {}).then(() => { if (note) return setState("thanked"); setJustReceived(true); setState("idle"); },(x: ApiError) => { setErr(x.message); setState("idle"); });
  };
  return (
    <Card asChild><section>
      <form className="grid gap-3" onSubmit={submit} noValidate>
        <h2>{received ? `Say thanks to ${santa}` : "Got your gift?"}</h2>
        {justReceived && <p className="small" role="status">Marked as received.</p>}
        <div className="grid gap-1 min-w-0">
          <Label htmlFor="ty">{received ? `Your thank-you to ${santa}` : `A thank-you to ${santa} (optional)`}</Label>
          <Textarea id="ty" name="note" rows={3} maxLength={280} placeholder="The shuttlecocks were perfect..." aria-invalid={!!err} aria-describedby="ty-err" onInput={() => setErr("")} />
        </div>
        <p id="ty-err" className="err-text empty:hidden" role="alert">{err}</p>
        <Button className="justify-self-start" type="submit" disabled={state === "busy"}>{received ? "Send thank-you" : "Mark received"}</Button>
      </form>
    </section></Card>
  );
}

function Leaderboard({ url, board, optIn, reload }: { url: string; board: Detective[] | null; optIn: boolean; reload: () => void }) {
  const [on, setOn] = useState(optIn);
  const [err, setErr] = useState("");
  const toggle = (v: boolean) => {
    setOn(v);
    setErr("");
    api("PUT", `${url}/me`, { leaderboardOptIn: v }).then(reload, () => { setOn(!v); setErr("We couldn't save that. Try again."); });
  };
  return (
    <Card asChild className="grid gap-3"><section aria-labelledby="lb">
      <h2 id="lb">Fastest detectives</h2>
      {!board ? <p className="small">The leaderboard opens at the reveal.</p> : (
        <>
          <p className="small">Fewest guesses to find their Santa.</p>
          {board.length ? (
            <ol className="grid list-none m-0 p-0">
              {board.map((d, i) => (
                <li key={i} className="flex items-center justify-between gap-3 min-h-[52px] py-2 border-t border-rule first:border-t-0">
                  <span className="flex items-center gap-3 min-w-0 [overflow-wrap:anywhere]">
                    <span className="grid place-items-center size-8 flex-none rounded-full bg-paper-3 text-sm tabular-nums">{i + 1}</span>{d.name}
                  </span>
                  <span className="small tabular-nums">{d.guesses} {d.guesses === 1 ? "guess" : "guesses"}</span>
                </li>
              ))}
            </ol>
          ) : <p className="muted">Nobody on the board yet.</p>}
        </>
      )}
      <Label className="flex gap-3 items-start min-h-11 cursor-pointer text-base text-ink">
        <Checkbox checked={on} onCheckedChange={(c) => toggle(c === true)} />
        <span>Show my name on the leaderboard<span className="small block">Off by default. Only people who opt in appear.</span></span>
      </Label>
      <p className="err-text empty:hidden" role="alert">{err}</p>
    </section></Card>
  );
}
