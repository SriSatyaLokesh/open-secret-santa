export type RevealModeValue = "private" | "party" | "none";

export const REVEAL_LINE: Record<RevealModeValue, string> = {
  private: "Each person sees only their own Santa at the reveal.",
  party: "At the reveal everyone sees who gave to whom. With Hint & Guess on and 6 or more people in the draw, they also see who guessed their Santa.",
  none: "No reveal. You learn your Santa only by guessing correctly.",
};
const TITLE: Record<RevealModeValue, string> = { private: "Private", party: "Party", none: "No reveal" };

/** "How the reveal works": a real radio group. After the draw only party → private is allowed, so the rest are disabled. */
export function RevealMode({ value = "private", drawn = false }: { value?: RevealModeValue; drawn?: boolean }) {
  const allowed = (m: RevealModeValue) => !drawn || (value === "party" && m === "private") || m === value;
  return (
    <fieldset className="grid gap-1 min-w-0 border-0 p-0 m-0" aria-describedby={drawn ? "rm-help" : undefined}>
      <legend className="text-base font-semibold text-ink mb-1 p-0">How the reveal works</legend>
      {(Object.keys(TITLE) as RevealModeValue[]).map((m) => (
        <label key={m} className="flex gap-3 items-start min-h-11 py-1 cursor-pointer text-base text-ink has-disabled:cursor-not-allowed has-disabled:text-ink-2">
          <input type="radio" name="revealMode" value={m} defaultChecked={m === value} disabled={!allowed(m)} className="mt-1 size-5 flex-none accent-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-offset-2" />
          <span><b className="block font-semibold">{TITLE[m]}</b><span className="small">{REVEAL_LINE[m]}</span></span>
        </label>
      ))}
      {drawn && <p id="rm-help" className="small">Fixed once names are drawn{value === "party" ? ", except that you can switch Party back to Private" : ""}.</p>}
    </fieldset>
  );
}
