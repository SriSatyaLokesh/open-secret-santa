import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, ApiError, type Me } from "../api";
import { GiftTag, tagClass } from "../components/GiftTag";

type As = "santa" | "giftee";
type Kind = "hint" | "question" | "answer" | "guess";
type Msg = { id: string; from: "me" | "them"; kind: Kind; body: string; guess?: { memberId: string; correct: boolean }; hidden?: boolean };
type Data = { messages: Msg[]; left: { mine: number; guesses: number | null }; gameOn: boolean; closed: boolean };
type Member = { id: string; name: string };

const KIND: Record<Kind, string> = { hint: "Hint", question: "Question", answer: "Answer", guess: "Guess" };
const KINDS: Record<As, Kind[]> = { santa: ["hint", "answer"], giftee: ["question", "guess"] };
const LINK = /https?:\/\/|www\./i; // same rule as the server's bodyAllowed
const PLACEHOLDER: Record<Kind, string> = {
  hint: "A clue that points at you without giving you away",
  answer: "Answer your giftee's question",
  question: "Ask your Santa anything",
  guess: "",
};
const STARTERS: Record<As, string[]> = {
  santa: ["I have been on a project you have heard of.", "My desk always has something green on it.", "You will see me at the 4pm chai run."],
  giftee: ["Are you on one of my projects?", "Do you sit near me?", "Is there a team you are always at the table with?"],
};

/** Thread for both sides of the caller's pairs: "My Santa" (as=giftee) and "My giftee" (as=santa). */
export default function Thread({ groupId }: { groupId: string }) {
  const [as, setAs] = useState<As>("giftee");
  const [data, setData] = useState<Data | null>(null);
  const [fail, setFail] = useState<ApiError | null>(null);
  const [people, setPeople] = useState<{ me: Me; members: Member[] } | null>(null);
  const [draft, setDraft] = useState("");
  const asRef = useRef(as);
  asRef.current = as;
  const url = `/api/groups/${groupId}`;

  /** Quiet refreshes keep what's on screen if they fail; the first load shows the error. */
  const load = (quiet = false) => {
    const want = asRef.current;
    return api<Data>("GET", `${url}/thread?as=${want}`).then(
      (d) => { if (asRef.current === want) { setData(d); setFail(null); } },
      (e: ApiError) => { if (!quiet && asRef.current === want) setFail(e); },
    );
  };

  useEffect(() => {
    Promise.all([api<Me>("GET", "/api/me"), api<Member[]>("GET", `${url}/members`)]).then(([me, members]) => setPeople({ me, members }), () => {});
  }, [url]);

  useEffect(() => {
    setData(null);
    setFail(null);
    setDraft("");
    load();
    // Refetch on focus and every 30 s while the page is visible. No websockets.
    const tick = () => document.visibilityState === "visible" && load(true);
    const t = setInterval(tick, 30_000);
    window.addEventListener("focus", tick);
    document.addEventListener("visibilitychange", tick);
    return () => { clearInterval(t); window.removeEventListener("focus", tick); document.removeEventListener("visibilitychange", tick); };
  }, [url, as]);

  const sides = (
    <div className="sides d:max-w-[420px]" role="group" aria-label="Which thread">
      <button type="button" aria-pressed={as === "giftee"} onClick={() => setAs("giftee")}>My Santa</button>
      <button type="button" aria-pressed={as === "santa"} onClick={() => setAs("santa")}>My giftee</button>
    </div>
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
      : fail.status === 404 ? ["There's no thread here for you", "You don't have a match on this side of the draw.", false]
      : ["We couldn't load this thread", "Nothing you sent is lost. Check your connection and try again.", true];
    return wrap(
      <section className={`card grid gap-4 justify-items-start ${retry ? "errbox" : ""}`} role={retry ? "alert" : undefined}>
        <h2 className="text-xl">{title}</h2>
        <p className="muted">{text}</p>
        {retry && <button className="btn btn--primary" type="button" onClick={() => { setFail(null); load(); }}>Try again</button>}
      </section>,
    );
  }

  if (!data || !people)
    return wrap(
      <div className="grid gap-4" aria-busy="true" aria-label="Loading thread">
        <div className="skel h-20" />
        <div className="skel h-16 w-[70%] rounded-card" />
        <div className="skel h-16 w-[55%] rounded-card justify-self-end" />
        <div className="skel h-32 rounded-card" />
      </div>,
    );

  if (!data.gameOn)
    return wrap(
      <section className="card grid gap-2">
        <h2 className="text-xl">Hint & Guess isn't running for this pair</h2>
        <p className="muted">It needs a group of at least 6 people, the organizer can switch it off, and anyone can opt out. Your gift exchange works the same either way.</p>
      </section>,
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

  return (
    <div className="grid gap-4 d:gap-6 d:grid-cols-[minmax(0,1fr)_340px] items-start">
      <aside className="grid gap-4 d:col-start-2 d:row-start-1 d:sticky d:top-4">
        <section className={`${tagClass("still")} gap-3 pt-10 d:pt-16`} aria-label="What you have left">
          <p role="status" aria-atomic="true">
            <strong>{data.left.mine} of 10</strong> messages left
            {data.left.guesses !== null && !found && <> · <strong>{data.left.guesses} of {guessCap}</strong> guesses left</>}
          </p>
          <Segs left={data.left.mine} total={10} />
          {data.left.guesses !== null && !found && guessCap > 0 && <Segs left={data.left.guesses} total={guessCap} />}
        </section>
        {data.closed && <p className="notice" role="status">This thread is closed.</p>}
      </aside>

      <div className="grid gap-4 min-w-0 d:col-start-1 d:row-start-1">
        {data.messages.length ? (
          <ol className="grid gap-4 list-none m-0 p-0" role="log" aria-label="Messages">
            {data.messages.map((m) => <Bubble key={m.id} m={m} as={as} nameOf={nameOf} canReport={open} />)}
          </ol>
        ) : open ? (
          <section className="card grid gap-4 justify-items-start">
            <h2 className="text-xl">{as === "giftee" ? "Ask your Santa the first question" : "Send your first hint"}</h2>
            <p className="muted">{as === "giftee" ? "Nobody has written yet. A good first question is small and friendly." : "Nothing sent yet. A first hint can be tiny, you have 10 messages."}</p>
            {data.left.mine > 0 && (
              <div className="grid gap-2 w-full">
                {STARTERS[as].map((t) => (
                  <button key={t} className="starter" type="button" onClick={() => { setDraft(t); document.getElementById("draft")?.focus(); }}>{t}</button>
                ))}
              </div>
            )}
          </section>
        ) : null}

        {open && (data.left.mine > 0 ? (
          <Composer as={as} url={url} draft={draft} setDraft={setDraft} reload={reload}
            others={people.members.filter((m) => m.id !== people.me.id)}
            guessBlock={as !== "giftee" ? null
              : found ? `You found your Santa: ${nameOf(found.guess!.memberId)}.`
              : data.left.guesses === 0 ? "No guesses left. Nothing is revealed, and questions still work." : null} />
        ) : (
          <p className="notice">You have used all 10 messages, so this thread is read only for you. {as === "giftee" ? "Your Santa can still reply." : "Your giftee can still write to you."}</p>
        ))}
      </div>
    </div>
  );
}

const Segs = ({ left, total }: { left: number; total: number }) => (
  <div className="segs" aria-hidden="true">{Array.from({ length: total }, (_, i) => <i key={i} className={i < left ? "on" : ""} />)}</div>
);

function Bubble({ m, as, nameOf, canReport }: { m: Msg; as: As; nameOf: (id: string) => string; canReport: boolean }) {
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
      {!mine && !m.hidden && m.kind !== "guess" && canReport && <Report id={m.id} />}
    </li>
  );
}

function Report({ id }: { id: string }) {
  const [s, setS] = useState<"idle" | "asking" | "busy" | "done" | "failed">("idle");
  const send = () => {
    setS("busy");
    api("POST", `/api/messages/${id}/report`).then(() => setS("done"), () => setS("failed"));
  };
  if (s === "done") return <p className="small" role="status">Reported. The organizer sees the text, never who wrote it.</p>;
  if (s === "idle") return <button className="quiet text-sm" type="button" onClick={() => setS("asking")}>Report</button>;
  return (
    <div className="grid gap-2 p-3 rounded-stock bg-paper-2 text-sm">
      <span>{s === "failed" ? "We couldn't send that report. Try again?" : "Report this message? The organizer will see the text, not who wrote it."}</span>
      <div className="flex gap-2 flex-wrap">
        <button className="btn btn--small" type="button" disabled={s === "busy"} onClick={send}>Send report</button>
        <button className="btn btn--small" type="button" onClick={() => setS("idle")}>Cancel</button>
      </div>
    </div>
  );
}

const SEND_ERR: Record<string, string> = {
  limit_reached: "That didn't go through: you're out of messages or guesses.",
  network: "We couldn't reach the server. Check your connection and try again.",
};

function Composer({ as, url, draft, setDraft, reload, others, guessBlock }: {
  as: As; url: string; draft: string; setDraft: (s: string) => void; reload: () => Promise<void>; others: Member[]; guessBlock: string | null;
}) {
  const [kind, setKind] = useState<Kind>(KINDS[as][0]);
  const [pick, setPick] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const k = KINDS[as].includes(kind) ? kind : KINDS[as][0];
  const linkBad = LINK.test(draft);
  const pickName = others.find((m) => m.id === pick)?.name;

  const post = (body: object) => {
    setBusy(true);
    setErr("");
    api("POST", `${url}/thread`, { as, kind: k, ...body })
      .then(() => { setDraft(""); setPick(null); return reload(); })
      .catch((e: ApiError) => {
        // closed / game off: the refetch shows the read-only state, worded neutrally.
        if (e.code === "thread_closed" || e.code === "game_off") return reload();
        setErr(SEND_ERR[e.code] ?? e.message);
        if (e.code === "limit_reached") return reload();
      })
      .finally(() => setBusy(false));
  };

  return (
    <section className="card grid gap-3" aria-label="Write a message">
      <div className="flex gap-2 flex-wrap" role="group" aria-label="Message type">
        {KINDS[as].map((x) => (
          <button key={x} className="opt" type="button" aria-pressed={k === x} onClick={() => { setKind(x); setErr(""); }}>{KIND[x]}</button>
        ))}
      </div>

      {k === "guess" ? (
        <>
          {guessBlock ? <p className="notice">{guessBlock}</p> : <p className="small">Pick from everyone in the group. You get an answer right away, and only you see it.</p>}
          <div className="flex flex-wrap gap-2" role="group" aria-label="Pick who you think your Santa is">
            {others.map((m) => (
              <button key={m.id} className="opt" type="button" aria-pressed={pick === m.id} disabled={!!guessBlock || busy}
                onClick={() => setPick(pick === m.id ? null : m.id)}>{m.name}</button>
            ))}
          </div>
          <button className="btn btn--primary justify-self-start" type="button" disabled={!pick || !!guessBlock || busy}
            onClick={() => post({ guessMemberId: pick })}>{pickName ? `Guess ${pickName}` : "Pick a name to guess"}</button>
        </>
      ) : (
        <form className="grid gap-3" onSubmit={(e) => { e.preventDefault(); if (draft.trim() && !linkBad) post({ body: draft.trim() }); }}>
          <div className="field">
            <label htmlFor="draft">Your {KIND[k].toLowerCase()}</label>
            <textarea id="draft" rows={3} maxLength={280} placeholder={PLACEHOLDER[k]} value={draft}
              aria-invalid={linkBad} aria-describedby="draft-help" onChange={(e) => { setDraft(e.target.value); setErr(""); }} />
            <p id="draft-help" className={linkBad ? "err-text" : "help"}>
              {linkBad ? "Links are not allowed. Text only." : `${280 - draft.length} characters left. Text only, no links.`}
            </p>
          </div>
          <button className="btn btn--primary justify-self-start" type="submit" disabled={busy || !draft.trim() || linkBad}>Send {KIND[k].toLowerCase()}</button>
        </form>
      )}
      <p className="err-text empty:hidden" role="alert">{err}</p>
    </section>
  );
}
