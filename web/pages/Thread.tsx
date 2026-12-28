import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiError, fmtDate, hasLink, loadTrouble, type Me } from "../api";
import { GiftTag, tagClass } from "../components/GiftTag";
import type { TabProps } from "./Group";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

type As = "santa" | "giftee";
type Kind = "hint" | "question" | "answer" | "guess";
type Msg = { id: string; from: "me" | "them"; kind: Kind; body: string; guess?: { memberId: string; correct: boolean }; hidden?: boolean };
type Data = { messages: Msg[]; left: { mine: number; guesses: number | null }; gameOn: boolean; closed: boolean; startsAt: string | null; guessing?: "open" | "not_yet" | "late" };
type Member = { id: string; name: string };

const KIND: Record<Kind, string> = { hint: "Hint", question: "Question", answer: "Answer", guess: "Guess" };
const KINDS: Record<As, Kind[]> = { santa: ["hint", "answer"], giftee: ["question", "guess"] };
const PLACEHOLDER: Record<Kind, string> = {
  hint: "A clue that points at you without giving you away",
  answer: "Answer your giftee's question",
  question: "Ask your Santa anything",
  guess: "",
};
const NO_GUESS = {
  open: "",
  not_yet: "Guessing starts once someone has opened their match. You can ask questions now.",
  late: "You joined after the draw, so you can't guess. Questions and hints still work.",
};
const STARTERS: Record<As, string[]> = {
  santa: ["I have been on a project you have heard of.", "My desk always has something green on it.", "You will see me at the 4pm chai run."],
  giftee: ["Are you on one of my projects?", "Do you sit near me?", "Is there a team you are always at the table with?"],
};

/** Thread for both sides of the caller's pairs: "My Santa" (as=giftee) and "My giftee" (as=santa). */
export default function Thread({ group }: Pick<TabProps, "group">) {
  const [as, setAs] = useState<As>("giftee");
  const [data, setData] = useState<Data | null>(null);
  const [fail, setFail] = useState<ApiError | null>(null);
  const [people, setPeople] = useState<{ me: Me; members: Member[] } | null>(null);
  const [draft, setDraft] = useState("");
  const asRef = useRef(as);
  asRef.current = as;
  const url = `/api/groups/${group.id}`;

  const peopleRef = useRef(people);

  /** Quiet refreshes keep what's on screen if they fail; the first load shows the error.
   *  Me and the member list ride along with the first load, so their failure shows too. */
  const load = (quiet = false) => {
    const want = asRef.current;
    const who = peopleRef.current
      ? Promise.resolve(peopleRef.current)
      : Promise.all([api<Me>("GET", "/api/me"), api<Member[]>("GET", `${url}/members`)]).then(([me, members]) => ({ me, members }));
    return Promise.all([api<Data>("GET", `${url}/thread?as=${want}`), who]).then(
      ([d, p]) => { peopleRef.current = p; setPeople(p); if (asRef.current === want) { setData(d); setFail(null); } },
      (e: ApiError) => {
        if (quiet || asRef.current !== want) return;
        if (e.status !== 404 || want !== "santa") return setFail(e);
        // No pair as Santa: ask /giftee once whether that's because the giftee left (it makes no match visible that wasn't already).
        return api<{ giftee: unknown }>("POST", `${url}/giftee`).then((g) => (g.giftee === null ? new ApiError(404, "giftee_left", "") : e), () => e)
          .then((f) => { if (asRef.current === want) setFail(f); });
      },
    );
  };

  useEffect(() => {
    setData(null);
    setFail(null);
    setDraft("");
    load();
    // Refetch on returning to the tab and every 30 s while it is visible. No websockets.
    const tick = () => document.visibilityState === "visible" && load(true);
    const t = setInterval(tick, 30_000);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); document.removeEventListener("visibilitychange", tick); };
  }, [url, as]);

  const sides = (
    <ToggleGroup type="single" variant="sides" className="d:max-w-[420px]" aria-label="Which thread" value={as} onValueChange={(v) => v && setAs(v as As)}>
      <ToggleGroupItem value="giftee">My Santa</ToggleGroupItem>
      <ToggleGroupItem value="santa">My giftee</ToggleGroupItem>
    </ToggleGroup>
  );
  const head = (
    <div className="grid gap-1">
      <h1 className="text-2xl">{as === "giftee" ? "Your Santa" : "Your giftee"}</h1>
      <p className="small">{as === "giftee"
        ? "Ask questions and make guesses. Your Santa sends hints and answers."
        : "Send hints and answer questions. Your giftee asks and guesses."}</p>
    </div>
  );
  const wrap = (body: ReactNode) => <div className="grid gap-4 d:gap-6">{head}{sides}{body}</div>;

  if (fail) {
    const [title, text, retry] =
      fail.code === "not_ready" ? ["Names haven't been drawn yet", "Hint & Guess opens once the organizer draws names.", false]
      : fail.code === "not_opened" ? ["Open your match first", "See who you're giving to on the My giftee tab, then come back here to send hints.", false]
      : fail.code === "giftee_left" ? ["Your giftee left the group", "The person you were giving to left the group. You don't need to get a gift.", false]
      : fail.status === 404 ? ["There's no thread here for you", "You don't have a match on this side of the draw.", false]
      : ["We couldn't load this thread", `Nothing you sent is lost. ${loadTrouble(fail)}`, true];
    const kids = (
      <>
        <h2 className="text-xl">{title}</h2>
        <p className="muted">{text}</p>
        {retry && <Button type="button" onClick={() => { setFail(null); load(); }}>Try again</Button>}
      </>
    );
    return wrap(
      retry ? <Alert variant="error" role="alert">{kids}</Alert>
        : <Card asChild className="grid gap-4 justify-items-start"><section>{kids}</section></Card>,
    );
  }

  if (!data || !people)
    return wrap(
      <div className="grid gap-4" aria-busy="true" role="status">
        <span className="sr-only">Loading thread…</span>
        <Skeleton className="h-20" />
        <Skeleton className="h-16 w-[70%] rounded-card" />
        <Skeleton className="h-16 w-[55%] rounded-card justify-self-end" />
        <Skeleton className="h-32 rounded-card" />
      </div>,
    );

  if (!data.gameOn)
    return wrap(
      <Card asChild className="grid gap-2"><section>
        <h2 className="text-xl">Hint & Guess isn't running for this pair</h2>
        <p className="muted">Your gift exchange works the same.</p>
      </section></Card>,
    );

  // Remote groups, before exchange day: the 30-second refresh swaps this for the board.
  if (data.startsAt)
    return wrap(
      <Card asChild className="grid gap-2"><section>
        <h2 className="text-xl">Hint & Guess starts on {fmtDate(group.exchangeDate)}</h2>
        <p className="muted">Hints and guesses open at 9:00 am, {group.timezone.replace(/_/g, " ")} time.</p>
      </section></Card>,
    );

  return wrap(<Board as={as} url={url} data={data} people={people} draft={draft} setDraft={setDraft} reload={() => load()} />);
}

function Board({ as, url, data, people, draft, setDraft, reload }: {
  as: As; url: string; data: Data; people: { me: Me; members: Member[] }; draft: string; setDraft: (s: string) => void; reload: () => Promise<void>;
}) {
  const nameOf = (id: string) => people.members.find((m) => m.id === id)?.name ?? "Someone";
  const guesses = data.messages.filter((m) => m.kind === "guess" && m.from === "me");
  const found = guesses.find((m) => m.guess?.correct);
  const guessCap = data.left.guesses === null ? 0 : data.left.guesses + guesses.length;
  const open = !data.closed;
  const noGuess = NO_GUESS[data.guessing ?? "open"];

  return (
    <div className="grid gap-4 d:gap-6 d:grid-cols-[minmax(0,1fr)_340px] items-start">
      <aside className="grid gap-4 d:col-start-2 d:row-start-1 d:sticky d:top-4">
        <section className={`${tagClass("still")} gap-3 pt-10 d:pt-16 d:mt-0`} aria-label="What you have left">
          {/* each count sits right above its own bar */}
          <div className="grid gap-2" role="status" aria-atomic="true">
            <p><strong>{data.left.mine} of 10</strong> messages left</p>
            <Segs left={data.left.mine} total={10} />
            {data.left.guesses !== null && !found && !noGuess && <>
              <p className="mt-2"><strong>{data.left.guesses} of {guessCap}</strong> guesses left</p>
              {guessCap > 0 && <Segs left={data.left.guesses} total={guessCap} />}
            </>}
          </div>
        </section>
        {data.closed && <Alert variant="notice" role="status">This thread is closed.</Alert>}
      </aside>

      <div className="grid gap-4 min-w-0 d:col-start-1 d:row-start-1">
        {data.messages.length ? (
          <div role="log" aria-label="Messages">
            <ol className="grid gap-4 list-none m-0 p-0">
              {data.messages.map((m) => <Bubble key={m.id} m={m} as={as} nameOf={nameOf} />)}
            </ol>
          </div>
        ) : open ? (
          <Card asChild className="grid gap-4 justify-items-start"><section>
            <h2 className="text-xl">{as === "giftee" ? "Ask your Santa the first question" : "Send your first hint"}</h2>
            <p className="muted">{as === "giftee" ? "Nobody has written yet. A good first question is small and friendly." : "Nothing sent yet. A first hint can be tiny, you have 10 messages."}</p>
            {data.left.mine > 0 && (
              <div className="grid gap-2 w-full">
                {STARTERS[as].map((t) => (
                  <button key={t} className="starter" type="button" onClick={() => { setDraft(t); document.getElementById("draft")?.focus(); }}>{t}</button>
                ))}
              </div>
            )}
          </section></Card>
        ) : null}

        {open && (data.left.mine > 0 || (as === "giftee" && (data.left.guesses ?? 0) > 0 && !found && !noGuess) ? (
          <Composer as={as} url={url} draft={draft} setDraft={setDraft} reload={reload}
            others={people.members.filter((m) => m.id !== people.me.id)}
            msgBlock={data.left.mine === 0 ? "You have used all 10 messages. You can still use your remaining guesses." : null}
            guessBlock={as !== "giftee" ? null
              : found ? `You found your Santa: ${nameOf(found.guess!.memberId)}.`
              : noGuess ? noGuess
              : data.left.guesses === 0 ? "No guesses left. Nothing is revealed, and questions still work." : null} />
        ) : (
          <Alert variant="notice">You have used all 10 messages, so this thread is read only for you. {as === "giftee" ? "Your Santa can still reply." : "Your giftee can still write to you."}</Alert>
        ))}
      </div>
    </div>
  );
}

const Segs = ({ left, total }: { left: number; total: number }) => (
  <div className="segs" aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} className={i < left ? "on" : ""} />)}</div>
);

function Bubble({ m, as, nameOf }: { m: Msg; as: As; nameOf: (id: string) => string }) {
  // The Santa only ever receives a correct guess; it shows as a line, never a name.
  if (m.kind === "guess" && m.from === "them") return <li className="system">Your giftee found you.</li>;
  const mine = m.from === "me";
  return (
    <li className={`msg ${mine ? "msg--mine" : ""}`}>
      <div className="flex items-center gap-2 flex-wrap">
        <span className={`kind kind--${m.kind}`}>{KIND[m.kind]}</span>
        <span className="small">{mine ? "You" : as === "giftee" ? "Your Santa" : "Your giftee"}</span>
      </div>
      <div className="bub">
        {m.hidden ? <p className="muted italic">The organizer hid this message.</p>
          : m.guess ? <p>You guessed <strong>{nameOf(m.guess.memberId)}</strong>.</p>
          : <p>{m.body}</p>}
      </div>
      {m.guess && !m.hidden && (m.guess.correct
        ? <GiftTag variant="coral" className="mt-6 px-6 pb-4 pt-12"><b className="[overflow-wrap:anywhere]">Yes! {nameOf(m.guess.memberId)} is your Santa</b></GiftTag>
        : <span className="verdict">Not them</span>)}
      {!mine && !m.hidden && m.kind !== "guess" && <Report id={m.id} />}
    </li>
  );
}

function Report({ id }: { id: string }) {
  const [s, setS] = useState<"idle" | "asking" | "busy" | "done" | "failed">("idle");
  const [back, setBack] = useState(false);
  const send = () => {
    setS("busy");
    api("POST", `/api/messages/${id}/report`).then(() => setS("done"), () => setS("failed"));
  };
  if (s === "done") return <p className="small" role="status">Reported. The organizer sees the text, never who wrote it.</p>;
  if (s === "idle") return <Button variant="ghost" className="text-sm" type="button" autoFocus={back} onClick={() => setS("asking")}>Report</Button>;
  return (
    <div className="grid gap-2 p-3 rounded-stock bg-paper-2 text-sm">
      <span>{s === "failed" ? "We couldn't send that report. Try again?" : "Report this message? The organizer will see the text, not who wrote it."}</span>
      <div className="flex gap-2 flex-wrap">
        <Button variant="secondary" size="sm" type="button" autoFocus disabled={s === "busy"} onClick={send}>Send report</Button>
        <Button variant="secondary" size="sm" type="button" onClick={() => { setBack(true); setS("idle"); }}>Cancel</Button>
      </div>
    </div>
  );
}

const SEND_ERR: Record<string, string> = {
  limit_reached: "That didn't go through: you're out of messages or guesses.",
  network: "We couldn't reach the server. Check your connection and try again.",
};

function Composer({ as, url, draft, setDraft, reload, others, msgBlock, guessBlock }: {
  as: As; url: string; draft: string; setDraft: (s: string) => void; reload: () => Promise<void>; others: Member[]; msgBlock: string | null; guessBlock: string | null;
}) {
  const [kind, setKind] = useState<Kind>(msgBlock && KINDS[as].includes("guess") ? "guess" : KINDS[as][0]);
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const k = KINDS[as].includes(kind) ? kind : KINDS[as][0];
  const linkBad = hasLink(draft);
  const pickName = others.find((m) => m.id === pick)?.name;

  const post = (body: object) => {
    setBusy(true);
    setErr("");
    api("POST", `${url}/thread`, { as, kind: k, ...body })
      .then(() => { setDraft(""); setPick(null); document.getElementById("draft")?.focus(); return reload(); })
      .catch((e: ApiError) => {
        // closed / game off / not started: the refetch shows that state, worded neutrally.
        if (["thread_closed", "game_off", "game_not_started"].includes(e.code)) return reload();
        setErr(SEND_ERR[e.code] ?? e.message);
        if (e.code === "limit_reached") return reload();
      })
      .finally(() => setBusy(false));
  };

  return (
    <Card asChild className="grid gap-3"><section aria-label="Write a message">
      <ToggleGroup type="single" variant="opt" aria-label="Message type" value={k} onValueChange={(v) => { if (v) { setKind(v as Kind); setErr(""); } }}>
        {KINDS[as].map((x) => <ToggleGroupItem key={x} value={x}>{KIND[x]}</ToggleGroupItem>)}
      </ToggleGroup>

      {k === "guess" ? (
        <>
          {guessBlock ? <Alert variant="notice">{guessBlock}</Alert> : <p className="small">Pick from everyone in the group. You get an answer right away, and only you see it.</p>}
          <ToggleGroup type="single" variant="opt" aria-label="Pick who you think your Santa is" value={pick ?? ""} onValueChange={(v) => setPick(v || null)} disabled={!!guessBlock || busy}>
            {others.map((m) => <ToggleGroupItem key={m.id} value={m.id}>{m.name}</ToggleGroupItem>)}
          </ToggleGroup>
          <Button className="justify-self-start" type="button" disabled={!pick || !!guessBlock || busy}
            onClick={() => post({ guessMemberId: pick })}>{pickName ? `Guess ${pickName}` : "Pick a name to guess"}</Button>
        </>
      ) : msgBlock ? (
        <Alert variant="notice">{msgBlock}</Alert>
      ) : (
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (draft.trim() && !linkBad) post({ body: draft.trim() }); }}>
          <div className="grid gap-1 min-w-0">
            <Label htmlFor="draft">Your {KIND[k].toLowerCase()}</Label>
            <Textarea id="draft" rows={3} maxLength={280} placeholder={PLACEHOLDER[k]} value={draft}
              aria-invalid={linkBad} aria-describedby={linkBad ? "draft-help draft-err" : "draft-help"} onChange={(e) => { setDraft(e.target.value); setErr(""); }} />
            <p id="draft-help" className="text-sm text-muted">{`${280 - draft.length} characters left. Text only, no links.`}</p>
            {linkBad && <p id="draft-err" className="err-text" role="alert">Links are not allowed. Text only.</p>}
          </div>
          <Button className="justify-self-start" type="submit" disabled={busy || !draft.trim() || linkBad}>Send {KIND[k].toLowerCase()}</Button>
        </form>
      )}
      <p className="err-text empty:hidden" role="alert">{err}</p>
    </section></Card>
  );
}
