import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError } from "../api";
import { GiftTag } from "../components/GiftTag";
import { Topbar } from "../components/Topbar";

const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
const tomorrow = () => { const d = new Date(); d.setDate(d.getDate() + 1); return ymd(d); };

function Invite({ name, code }: { name: string; code: string }) {
  const link = `${location.origin}/join/${code}`;
  const message = `Join our Secret Santa group "${name}": ${link} (code ${code})`;
  const [copied, setCopied] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  const copy = () =>
    navigator.clipboard.writeText(message).then(
      () => setCopied("Copied. Paste it anywhere."),
      () => setCopied("Couldn't copy. Select the link above and copy it."),
    );
  return (
    <GiftTag aria-labelledby="inv-h">
      <span className="pill pill--coral">Group created</span>
      <h2 id="inv-h" ref={heading} tabIndex={-1} className="text-xl max-w-none">Invite people to {name}</h2>
      <p className="muted">Anyone with this link or code can join until names are drawn.</p>
      <div className="code" role="img" aria-label={`Code ${code.split("").join(" ")}`}>
        {code.split("").map((c, i) => <span key={i}>{c}</span>)}
      </div>
      <p className="text-sm [overflow-wrap:anywhere]"><a href={link}>{link}</a></p>
      <div className="flex flex-wrap gap-3">
        <a className="btn btn--primary flex-[1_1_200px]" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener">
          Share on WhatsApp
        </a>
        <button className="btn flex-[1_1_200px]" type="button" onClick={copy}>Copy invite link</button>
      </div>
      <p className="text-sm text-mint-deep min-h-[1.4em]" role="status">{copied}</p>
      <Link className="btn btn--small justify-self-start" to="/groups">Done, back to my groups</Link>
    </GiftTag>
  );
}

export function NewGroup() {
  const [created, setCreated] = useState<{ name: string; code: string } | null>(null);
  const [budgetError, setBudgetError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget;
    const d = new FormData(f);
    const budgetMin = Number(d.get("budgetMin")), budgetMax = Number(d.get("budgetMax"));
    if (budgetMax < budgetMin) {
      setBudgetError("The highest budget needs to be at least the lowest.");
      (f.elements.namedItem("budgetMax") as HTMLInputElement).focus();
      return;
    }
    setBudgetError("");
    setError("");
    setBusy(true);
    const name = String(d.get("name")).trim();
    try {
      const { code } = await api<{ id: string; code: string }>("POST", "/api/groups", {
        name,
        budgetMin,
        budgetMax,
        houseRules: String(d.get("houseRules")),
        exchangeDate: String(d.get("exchangeDate")),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        gameOn: d.get("gameOn") === "on",
      });
      setCreated({ name, code });
    } catch (err) {
      const m = err instanceof ApiError && err.code === "invalid_input" ? err.message : "";
      setError(
        m.startsWith("exchangeDate") ? "Pick an exchange date after today."
        : m.startsWith("budget") ? "Budgets are whole rupees, and the highest needs to be at least the lowest."
        : m.startsWith("name") ? "Give your group a name of up to 60 characters."
        : m ? `Check the form: ${m}.`
        : "We couldn't create the group. Your details are still here, so try again.");
      setBusy(false);
    }
  };

  return (
    <main className="app">
      <Topbar />
      <div className="grid gap-4 w-full d:max-w-[640px]">
        {created ? <Invite {...created} /> : (
          <>
            <Link className="quiet justify-self-start inline-flex items-center" to="/groups">Back</Link>
            <form className="card grid gap-4" onSubmit={submit} aria-labelledby="new-h">
              <h1 id="new-h">Create a group</h1>
              <div className="field">
                <label htmlFor="name">Group name</label>
                <input id="name" name="name" required maxLength={60} autoComplete="off" placeholder="Payments Pod" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="field">
                  <label htmlFor="budgetMin">Budget from (₹)</label>
                  <input id="budgetMin" name="budgetMin" type="number" inputMode="numeric" required min={1} step={1} defaultValue={500} />
                </div>
                <div className="field">
                  <label htmlFor="budgetMax">Budget up to (₹)</label>
                  <input id="budgetMax" name="budgetMax" type="number" inputMode="numeric" required min={1} step={1} defaultValue={1000}
                    aria-invalid={!!budgetError} aria-describedby={budgetError ? "budget-err" : undefined} />
                </div>
                {budgetError && <p id="budget-err" className="err-text col-span-2" role="alert">{budgetError}</p>}
              </div>
              <div className="field">
                <label htmlFor="houseRules">House rules</label>
                <textarea id="houseRules" name="houseRules" maxLength={1000} placeholder="No mugs, no candles. Something you would want yourself." />
              </div>
              <div className="field">
                <label htmlFor="exchangeDate">Exchange date</label>
                <input id="exchangeDate" name="exchangeDate" type="date" required min={tomorrow()} aria-describedby="date-help" />
                <span id="date-help" className="help">The day everyone hands over their gift. Names are revealed at 9 am that day.</span>
              </div>
              <label className="check">
                <input type="checkbox" name="gameOn" defaultChecked />
                <span><b>Hint &amp; Guess</b><span className="small">Giftees can send anonymous hints, and you can guess who your Santa is.</span></span>
              </label>
              {error && <p className="err-text" role="alert">{error}</p>}
              <button className="btn btn--primary" type="submit" disabled={busy}>{busy ? "Creating…" : "Create group"}</button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
