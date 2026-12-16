import { useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { assignEmojis, sortRevealPairs, type Pair } from "../lib/revealCards";
import "./RevealCards.css";

const DESKTOP_MQ = "(min-width: 720px)";

function GuessBadge({ guesses }: { guesses?: number | null }) {
  return (
    <span className={`rc-badge ${guesses != null ? "rc-badge--yes" : "rc-badge--no"}`}>
      {guesses != null ? `✓ Guessed in ${guesses}` : "Didn't guess"}
    </span>
  );
}

/** Party mode: who gave to whom as hanging flip cards and an alphabetical table, or one fixed line. */
export function RevealCards({ pairs }: { pairs: Pair[] | null }) {
  return (
    <Card asChild className="wall grid gap-3 min-w-0">
      <section aria-labelledby="wall-h">
        <h2 id="wall-h">Who gave to whom</h2>
        {pairs ? (
          <Wall pairs={pairs} />
        ) : (
          <p className="small">Some Santas are staying secret, so everyone sees only their own.</p>
        )}
      </section>
    </Card>
  );
}

function Wall({ pairs }: { pairs: Pair[] }) {
  const sorted = useMemo(() => sortRevealPairs(pairs), [pairs]);
  const pairKey = pairs.map((p) => p.giftee.id).sort().join(",");
  const pairsRef = useRef(pairs);
  pairsRef.current = pairs;
  const emojis = useMemo(() => {
    void pairKey;
    return assignEmojis(pairsRef.current);
  }, [pairKey]);
  const results = pairs.some((p) => p.guesses !== undefined);

  const [desktop, setDesktop] = useState(() =>
    typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia(DESKTOP_MQ).matches
      : false,
  );
  const [flippedId, setFlippedId] = useState<string | null>(null);
  const [modalPair, setModalPair] = useState<Pair | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(DESKTOP_MQ);
    const sync = (matches: boolean) => {
      setDesktop(matches);
      if (matches) setModalPair(null);
      else setFlippedId(null);
    };
    sync(mql.matches);
    const onChange = (e: MediaQueryListEvent) => sync(e.matches);
    mql.addEventListener("change", onChange);
    return () => mql.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    if (modalPair) {
      wasOpen.current = true;
      closeRef.current?.focus();
      const onKey = (e: KeyboardEvent) => {
        if (e.key === "Escape") {
          e.preventDefault();
          setModalPair(null);
        } else if (e.key === "Tab") {
          // Only one interactive control exists inside the pop-up dialog.
          e.preventDefault();
          closeRef.current?.focus();
        }
      };
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      triggerRef.current?.focus();
    }
  }, [modalPair]);

  const handleCardClick = (pair: Pair, e: MouseEvent<HTMLButtonElement>) => {
    if (desktop) {
      setFlippedId((cur) => (cur === pair.giftee.id ? null : pair.giftee.id));
    } else {
      triggerRef.current = e.currentTarget;
      setModalPair(pair);
    }
  };

  return (
    <>
      <p className="small">
        {results && `${pairs.filter((p) => p.guesses != null).length} of ${pairs.length} guessed their Santa. `}
        Hover or tap a card to reveal their Santa, or scroll down for the table.
      </p>
      <div className="rc">
        <a className="rc-skip" href="#wall-t">Skip to the table</a>
        <div className="rc-grid">
          {sorted.map((pair) => {
            const isFlipped = flippedId === pair.giftee.id;
            const gifteeEmoji = emojis.get(pair.giftee.id) ?? "🎁";
            const santaEmoji = emojis.get(pair.santa.id) ?? "🎅";
            return (
              <button
                key={pair.giftee.id}
                type="button"
                className={`rc-card ${isFlipped ? "is-flipped" : ""}`}
                aria-pressed={desktop ? isFlipped : undefined}
                onClick={(e) => handleCardClick(pair, e)}
              >
                <span className="rc-inner">
                  <span className="rc-face rc-front" aria-hidden={isFlipped || undefined}>
                    <span className="rc-emoji" aria-hidden="true">{gifteeEmoji}</span>{" "}
                    <span className="rc-name">{pair.giftee.name}</span>
                  </span>
                  <span className="rc-face rc-back" aria-hidden={!isFlipped}>
                    <span className="rc-was">{pair.giftee.name}'s Santa was</span>{" "}
                    <span className="rc-santa-emoji" aria-hidden="true">{santaEmoji}</span>{" "}
                    <span className="rc-santa-name">{pair.santa.name}</span>
                    {results && <>{" "}<GuessBadge guesses={pair.guesses} /></>}
                  </span>
                </span>
              </button>
            );
          })}
        </div>

        <table className="rc-table" id="wall-t" tabIndex={-1}>
          <caption>The same details as a list, ordered alphabetically by person.</caption>
          <thead>
            <tr>
              <th scope="col">Person</th>
              <th scope="col">Secret Santa</th>
              {results && <th scope="col">Did they guess?</th>}
            </tr>
          </thead>
          <tbody>
            {sorted.map((l) => (
              <tr key={l.giftee.id}>
                <th scope="row">{l.giftee.name}</th>
                <td>{l.santa.name}</td>
                {results && (
                  <td>{l.guesses != null ? `Yes, in ${l.guesses} ${l.guesses === 1 ? "guess" : "guesses"}` : "No"}</td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {modalPair && (
        <div
          className="rc-backdrop"
          onClick={(e) => { if (e.target === e.currentTarget) setModalPair(null); }}
        >
          <div className="rc-dialog" role="dialog" aria-modal="true" aria-labelledby="rc-pop-title" aria-describedby="rc-pop-desc">
            <div className="rc-pop-card">
              <div className="rc-pop-inner">
                <div className="rc-pop-face rc-pop-front" aria-hidden="true">
                  <span className="rc-emoji">{emojis.get(modalPair.giftee.id) ?? "🎁"}</span>{" "}
                  <span className="rc-name">{modalPair.giftee.name}</span>
                </div>
                <div className="rc-pop-face rc-pop-back">
                  <p id="rc-pop-title" className="rc-was">{modalPair.giftee.name}'s Santa was</p>{" "}
                  <span className="rc-santa-emoji" aria-hidden="true">{emojis.get(modalPair.santa.id) ?? "🎅"}</span>{" "}
                  <div id="rc-pop-desc" className="rc-pop-desc">
                    <span className="rc-santa-name">{modalPair.santa.name}</span>
                    {results && <>{" "}<GuessBadge guesses={modalPair.guesses} /></>}
                  </div>
                </div>
              </div>
            </div>
            <Button ref={closeRef} type="button" variant="secondary" size="sm" className="min-h-11" onClick={() => setModalPair(null)}>
              Close
            </Button>
          </div>
        </div>
      )}
    </>
  );
}
