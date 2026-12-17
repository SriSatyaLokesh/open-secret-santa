import { useEffect, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { api, ApiError, capMessage } from "../api";
import { GiftTag } from "../components/GiftTag";
import { Topbar } from "../components/Topbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { BackButton } from "../components/BackButton";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { GroupType } from "../components/GroupType";
import { RevealMode, type RevealModeValue } from "../components/RevealMode";
import { ThemePicker, type ThemeValue } from "../components/ThemePicker";
import { refusedDate, scheduleFields } from "../lib/dates";

function Invite({ name, code }: { name: string; code: string }) {
  const link = `${location.origin}/join/${code}`;
  const message = `Join our Secret Santa group "${name}": ${link} (code ${code})`;
  const [copied, setCopied] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus(), []);
  useEffect(() => { document.title = `Invite people to ${name} · Secret Santa`; }, [name]);
  const copy = () =>
    navigator.clipboard.writeText(message).then(
      () => setCopied("Copied. Paste it anywhere."),
      () => setCopied("Couldn't copy. Select the link above and copy it."),
    );
  return (
    <GiftTag aria-labelledby="inv-h">
      <Badge variant="coral">Group created</Badge>
      <h1 id="inv-h" ref={heading} tabIndex={-1} className="text-xl max-w-none">Invite people to {name}</h1>
      <p className="muted">People with this link or code ask to join, and an admin approves them.</p>
      <div className="code" role="img" aria-label={`Code ${code.split("").join(" ")}`}>
        {code.split("").map((c, i) => <span key={i}>{c}</span>)}
      </div>
      <p className="text-sm [overflow-wrap:anywhere]"><a href={link}>{link}</a></p>
      <div className="flex flex-wrap gap-3">
        <Button asChild className="flex-[1_1_200px]">
          <a href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener">Share on WhatsApp</a>
        </Button>
        <Button variant="secondary" className="flex-[1_1_200px]" type="button" onClick={copy}>Copy invite link</Button>
      </div>
      <p className="text-sm text-mint-deep min-h-[1.4em]" role="status">{copied}</p>
      <Button variant="secondary" size="sm" className="justify-self-start" asChild><Link to="/groups">Done, back to my groups</Link></Button>
    </GiftTag>
  );
}

export function NewGroup() {
  const [created, setCreated] = useState<{ name: string; code: string } | null>(null);
  const [budgetError, setBudgetError] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [none, setNone] = useState(false); // "No reveal" renames the reveal date
  useEffect(() => { document.title = "Create a group · Secret Santa"; }, []);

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
        ...scheduleFields(d),
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        gameOn: d.get("gameOn") === "on",
        revealMode: d.get("revealMode") as RevealModeValue,
        theme: d.get("theme") as ThemeValue,
      });
      setCreated({ name, code });
    } catch (err) {
      const m = err instanceof ApiError && err.code === "invalid_input" ? err.message : "";
      setError(
        refusedDate(m) ? refusedDate(m)
        : m.startsWith("budget") ? "Budgets are whole rupees up to 10,000,000, and the highest needs to be at least the lowest."
        : m.startsWith("name") ? "Give your group a name of up to 60 characters."
        : m ? `Check the form: ${m}.`
        : capMessage(err) ? capMessage(err)!
        : "We couldn't create the group. Your details are still here, so try again.");
      setBusy(false);
    }
  };

  return (
    <div className="app">
      <Topbar />
      <main id="main" tabIndex={-1} className="grid gap-4 w-full max-w-[640px] mx-auto">
        {created ? <Invite {...created} /> : (
          <>
            <BackButton to="/groups">My groups</BackButton>
            <Card asChild className="grid gap-4"><form onSubmit={submit} onChange={(e) => { const t = e.target as unknown as HTMLInputElement; if (t.name === "revealMode") setNone(t.value === "none"); }} aria-labelledby="new-h">
              <h1 id="new-h">Create a group</h1>
              <div className="grid gap-1 min-w-0">
                <Label htmlFor="name">Group name</Label>
                <Input id="name" name="name" required maxLength={60} autoComplete="off" placeholder="Payments Pod" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div className="grid gap-1 min-w-0">
                  <Label htmlFor="budgetMin">Budget from (₹)</Label>
                  <Input id="budgetMin" name="budgetMin" type="number" inputMode="numeric" required min={1} max={10_000_000} step={1} defaultValue={500} />
                </div>
                <div className="grid gap-1 min-w-0">
                  <Label htmlFor="budgetMax">Budget up to (₹)</Label>
                  <Input id="budgetMax" name="budgetMax" type="number" inputMode="numeric" required min={1} max={10_000_000} step={1} defaultValue={1000}
                    aria-invalid={!!budgetError} aria-describedby={budgetError ? "budget-err" : undefined} />
                </div>
                {budgetError && <p id="budget-err" className="err-text col-span-2" role="alert">{budgetError}</p>}
              </div>
              <div className="grid gap-1 min-w-0">
                <Label htmlFor="houseRules">House rules</Label>
                <Textarea id="houseRules" name="houseRules" maxLength={1000} placeholder="No mugs, no candles. Something you would want yourself." />
              </div>
              <GroupType none={none} />
              <Label className="flex gap-3 items-start min-h-11 cursor-pointer text-base text-ink">
                <Checkbox name="gameOn" defaultChecked />
                <span><b className="block font-semibold">Hint &amp; Guess</b><span className="small">Giftees can send anonymous hints, and you can guess who your Santa is.</span></span>
              </Label>
              <RevealMode />
              <ThemePicker />
              {error && <p className="err-text" role="alert">{error}</p>}
              <Button type="submit" disabled={busy}>{busy ? "Creating…" : "Create group"}</Button>
            </form></Card>
          </>
        )}
      </main>
    </div>
  );
}
