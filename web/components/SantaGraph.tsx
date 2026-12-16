import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { Card } from "@/components/ui/card";
import { chains, type Chain, type Pair } from "../lib/chains";
import "./SantaGraph.css";

const GAP_X = 44, GAP_Y = 38, TAG_H = 64, TAG_W = 136;
const inGuesses = (n: number) => `in ${n} ${n === 1 ? "guess" : "guesses"}`;

const Tick = ({ x, y }: { x: number; y: number }) => (
  <g transform={`translate(${x} ${y})`}><circle className="bd" r="8.5" /><path className="tk" d="M-3.6 .3l2.5 2.6 4.8-5.6" /></g>
);
const Head = ({ x, y, turn }: { x: number; y: number; turn: number }) => (
  <path className="hd" transform={`translate(${x} ${y}) rotate(${turn})`} d="M0 0L-10 -6L-10 6Z" />
);

/** Where each tag goes: wind down through columns 2 and up, then come back up column 1, so the last is next to the first.
 *  That needs an even number of rows (or just 2 columns), and only column 1 may have empty cells. */
function place(n: number, width: number) {
  const tagW = Math.min(TAG_W, (width - GAP_X) / 2);
  let cols = Math.max(2, Math.floor((width + GAP_X) / (tagW + GAP_X))), rows = Math.ceil(n / 2);
  for (; cols > 2; cols--) {
    const r = 2 * Math.ceil(n / cols / 2);
    if (r * (cols - 1) < n) { rows = r; break; }
  }
  const cells: [number, number][] = [[0, 0]];
  for (let y = 0; y < rows; y++) for (let k = 1; k < cols; k++) cells.push([y % 2 ? cols - k : k, y]);
  for (let y = rows - 1; cells.length < n; y--) cells.push([0, y]);
  return {
    tagW, w: cols * tagW + (cols - 1) * GAP_X, h: rows * TAG_H + (rows - 1) * GAP_Y + 6,
    at: cells.map(([x, y]) => ({ x: x * (tagW + GAP_X) + tagW / 2, y: y * (TAG_H + GAP_Y) + TAG_H / 2 })),
  };
}

/** One arrow between tag centres: along a row, along a column, or home to the start round the empty corner. */
function arrow(from: { x: number; y: number }, to: { x: number; y: number }, tagW: number) {
  if (from.y === to.y) {
    const s = Math.sign(to.x - from.x), a = from.x + s * (tagW / 2 + 4), b = to.x - s * (tagW / 2 + 4), mid = (a + b) / 2;
    return { d: `M${a} ${from.y}Q${mid} ${from.y + 9} ${b - s * 8} ${from.y + 2}`, head: { x: b, y: from.y, turn: s > 0 ? -14 : 194 }, tick: { x: mid, y: from.y - 10 } };
  }
  if (from.x === to.x) {
    const s = Math.sign(to.y - from.y), a = from.y + s * (TAG_H / 2 + 5), b = to.y - s * (TAG_H / 2 + 5), mid = (a + b) / 2;
    return { d: `M${from.x} ${a}Q${from.x + 7} ${mid} ${from.x + 1} ${b - s * 8}`, head: { x: from.x, y: b, turn: s > 0 ? 97 : -97 }, tick: { x: from.x - 14, y: mid } };
  }
  const a = from.x - tagW / 2 - 4, b = to.y + TAG_H / 2 + 5;
  return { d: `M${a} ${from.y}H${to.x + 18}Q${to.x} ${from.y} ${to.x} ${from.y - 18}V${b + 8}`, head: { x: to.x, y: b, turn: -90 }, tick: { x: to.x - 14, y: (from.y + b) / 2 } };
}

/** Gives each tag the largest type its whole name fits in (sizes in SantaGraph.css). */
function fitNames(trail: HTMLElement) {
  for (const tag of trail.querySelectorAll<HTMLElement>(".gt")) {
    const name = tag.firstElementChild!;
    for (const size of ["0", "1", "2"]) {
      tag.dataset.size = size;
      // Letters can reach a pixel or two past a line box; a hidden line is 11px or more.
      if (name.scrollWidth <= name.clientWidth && name.scrollHeight <= name.clientHeight + 4) break;
    }
  }
}

function Trail({ chain: { people, links }, width, sel, near, onPick }:
  { chain: Chain; width: number; sel: string | null; near: (string | undefined)[]; onPick: (id: string) => void }) {
  const { tagW, w, h, at } = place(people.length, width);
  const ref = useRef<HTMLDivElement>(null);
  const names = people.map((p) => p.name).join("\n");
  useLayoutEffect(() => {
    const fit = () => { if (ref.current) fitNames(ref.current); };
    fit();
    document.fonts.ready.then(fit); // the first measure may have used the fallback font
  }, [tagW, names]);
  return (
    <div ref={ref} className="trail" role="group" aria-label="Who gave to whom, as a trail of tags" style={{ width: w, height: h }}>
      <svg width={w} height={h} aria-hidden="true">
        {links.map((l, i) => {
          const { d, head, tick } = arrow(at[i], at[(i + 1) % people.length], tagW);
          const on = sel !== null && (l.santa.id === sel || l.giftee.id === sel);
          return (
            <g key={l.santa.id} className={`lk ${l.guesses === null ? "no" : ""} ${on ? "on" : ""}`} style={{ "--i": i / links.length } as CSSProperties}>
              <path className="ln" d={d} /><Head {...head} />{l.guesses != null && <Tick {...tick} />}
            </g>
          );
        })}
      </svg>
      {people.map((p, i) => (
        <button key={p.id} type="button" title={p.name} aria-current={p.id === sel || undefined}
          aria-label={links[i] ? `${p.name}, gave to ${links[i].giftee.name}` : p.name}
          className={`gt ${p.id === sel ? "sel" : near.includes(p.id) ? "near" : ""}`}
          style={{ left: at[i].x - tagW / 2, top: at[i].y - TAG_H / 2, width: tagW, height: TAG_H }}
          onFocus={(e) => { if (e.currentTarget.matches(":focus-visible")) onPick(p.id); }} onClick={() => onPick(p.id)}>
          <span>{p.name}</span>
        </button>
      ))}
    </div>
  );
}

const Key = ({ guessed, text }: { guessed: boolean; text: string }) => (
  <li>
    <svg width="52" height="28" aria-hidden="true"><g className={guessed ? "" : "no"}>
      <path className="ln" d="M2 21H41" /><Head x={51} y={21} turn={0} />{guessed && <Tick x={21} y={9} />}
    </g></svg>
    {text}
  </li>
);

/** Party mode: who gave to whom as a trail of tags and as a table, or one fixed line
 *  (the server sends null whatever the number of hidden Santas). */
export function SantaGraph({ pairs }: { pairs: Pair[] | null }) {
  return (
    <Card asChild className="wall grid gap-3 min-w-0"><section aria-labelledby="wall-h">
      <h2 id="wall-h">Who gave to whom</h2>
      {pairs ? <Graph pairs={pairs} /> : <p className="small">Some Santas are staying secret, so everyone sees only their own.</p>}
    </section></Card>
  );
}

function Graph({ pairs }: { pairs: Pair[] }) {
  const loops = chains(pairs);
  const results = pairs.some((p) => p.guesses !== undefined);
  const [sel, setSel] = useState<string | null>(null);
  const [width, setWidth] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const say = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const el = box.current!, fit = () => setWidth(el.clientWidth);
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  // Keep the chosen tag clear of the status, whose height depends on the names.
  useEffect(() => {
    const tag = box.current!.querySelector<HTMLElement>(".gt.sel");
    if (!tag) return;
    tag.style.scrollMarginBottom = `${say.current!.offsetHeight + 16}px`;
    tag.scrollIntoView({ block: "nearest" });
  }, [sel]);
  // On the document: after a tap, some browsers leave focus outside the trail.
  useEffect(() => {
    const clear = (e: KeyboardEvent) => { if (e.key === "Escape") setSel(null); };
    document.addEventListener("keydown", clear);
    return () => document.removeEventListener("keydown", clear);
  }, []);

  // Either can be missing at the end of an open chain.
  const gave = pairs.find((p) => p.santa.id === sel), got = pairs.find((p) => p.giftee.id === sel);
  const said = [
    gave && `${gave.santa.name} gave to ${gave.giftee.name}.`,
    got && `${got.santa.name} gave to ${got.giftee.name}${!results ? "" : got.guesses != null ? `, who guessed it ${inGuesses(got.guesses)}` : ", who didn't guess"}.`,
  ].filter(Boolean).join(" ");

  return (
    <>
      <p className="small">
        {results && `${pairs.filter((p) => p.guesses != null).length} of ${pairs.length} guessed their Santa. `}
        Each arrow goes from a Santa to the person they gave to. Tap a name to follow it.
      </p>
      <div className="sg">
        {results && (
          <ul className="sg-key" aria-label="Key">
            <Key guessed text="Giftee guessed their Santa" />
            <Key guessed={false} text="Giftee didn't guess" />
          </ul>
        )}
        <a className="sg-skip" href="#wall-t">Skip to the table</a>
        {/* Tapping the space between tags clears the choice; Escape does the same from the keyboard. */}
        <div ref={box} className="sg-loops" onClick={(e) => { if (!(e.target as Element).closest("button")) setSel(null); }}>
          {width > 0 && loops.map((c, i) => (
            <figure key={c.people[0].id} className="sg-loop">
              {loops.length > 1 && <figcaption>{c.closed ? "Loop" : "Chain"} {i + 1} of {loops.length}, {c.people.length} people</figcaption>}
              <Trail chain={c} width={width} sel={sel} near={[gave?.giftee.id, got?.santa.id]} onPick={setSel} />
            </figure>
          ))}
        </div>
        <p ref={say} className="sg-say" role="status">{said}</p>
        <table className="sg-table" id="wall-t" tabIndex={-1}>
          <caption>The same details as a list. Each person is followed by the one they gave to.</caption>
          <thead><tr><th scope="col">Santa</th><th scope="col">Gave to</th>{results && <th scope="col">Did the giftee guess?</th>}</tr></thead>
          {loops.map((c) => (
            <tbody key={c.people[0].id}>
              {c.links.map((l) => (
                <tr key={l.santa.id} className={l.santa.id === sel ? "sel" : undefined}>
                  <th scope="row">{l.santa.name}</th><td>{l.giftee.name}</td>
                  {results && <td>{l.guesses != null ? `Yes, ${inGuesses(l.guesses)}` : "No"}</td>}
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </>
  );
}
