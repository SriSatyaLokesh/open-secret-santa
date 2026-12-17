import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, COUNTRY, fmtDate, inr, loadTrouble } from "../api";
import { Countdown } from "../components/Countdown";
import { GiftTag } from "../components/GiftTag";
import { TYPE_LINE } from "../components/GroupType";
import { REVEAL_LINE, type RevealModeValue } from "../components/RevealMode";
import { GroupShell } from "../components/GroupShell";
import { useGroupTheme, type ThemeValue } from "../components/ThemePicker";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { BackButton } from "../components/BackButton";
import { SELECT } from "../lib/utils";
import { Skeleton } from "@/components/ui/skeleton";
import type { Group } from "./Group";

type Preview = {
  name: string; budgetMin: number; budgetMax: number; exchangeDate: string; memberCount: number; drawState: string; revealMode: RevealModeValue; groupType: Group["groupType"]; revealDate: string | null; openCards: boolean; theme: ThemeValue;
  member: boolean; pending: boolean; restricted?: boolean; id?: string;
};

const ERRORS: Record<string, (name?: string) => [string, string]> = {
  not_found: () => ["We couldn't find that invite.", "The code may have a typo, or the organizer reset it. Check it with whoever invited you."],
  group_locked: () => ["This group has already drawn names.", "Ask the organizer to add you next time."],
  group_full: (name) => ["This group is full.", `${name ?? "This group"} has reached its limit of 100 people. Ask the organizer if someone can make room.`],
  restricted: () => ["Your access to this group is restricted.", "An admin of this group has restricted your access. Ask them if you think this is a mistake."],
};

function Shell({ theme, children }: { theme?: ThemeValue; children: ReactNode }) {
  return <GroupShell theme={theme} full><div className="grid w-full max-w-[640px] mx-auto">{children}</div></GroupShell>;
}

function Problem({ title, body, action }: { title: string; body: string; action: ReactNode }) {
  return (
    <Alert variant="error" role="alert" className="mt-6">
      <h1>{title}</h1>
      <p className="lede">{body}</p>
      {action}
    </Alert>
  );
}

export function Join() {
  const { code = "" } = useParams();
  useEffect(() => { document.title = "Join a group · Secret Santa"; }, []);
  return <InviteStep code={code} />;
}

/** Joining is a request: an admin of the group approves it before you're in. */
function InviteStep({ code }: { code: string }) {
  const [g, setG] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<ApiError | null>(null); // a late join the server turned down, in its own words
  const [busy, setBusy] = useState(false);
  const [country, setCountry] = useState("");
  const [noCountry, setNoCountry] = useState(false);
  const navigate = useNavigate();
  const load = () => {
    setError(null);
    api<Preview>("GET", `/api/join/${encodeURIComponent(code)}`).then(
      (p) => (p.id ? navigate(`/g/${encodeURIComponent(p.id)}`, { replace: true }) : p.restricted ? setError("restricted") : setG(p)),
      (e) => setError(e instanceof ApiError ? e.code : "network"),
    );
  };
  useEffect(load, [code]);
  const theme = useGroupTheme(g?.theme);

  const path = `/api/join/${encodeURIComponent(code)}`;
  const join = async () => {
    if (!country) {
      setError(null);
      setNoCountry(true);
      document.getElementById("country")?.focus();
      return;
    }
    setBusy(true);
    setRefused(null);
    try {
      const r = await api<{ id?: string; pending?: boolean }>("POST", path, { country });
      if (r.id) return navigate(`/g/${encodeURIComponent(r.id)}`, { replace: true });
      setG({ ...g!, pending: true });
    } catch (e) {
      // After the draw the server says why (too close to the swap, nobody left to splice in, or a race).
      if (e instanceof ApiError && g!.drawState !== "open" && (e.code === "group_locked" || e.code === "conflict")) setRefused(e);
      else setError(e instanceof ApiError ? e.code : "network");
    }
    setBusy(false);
  };
  const withdraw = async () => {
    setBusy(true);
    try {
      await api("DELETE", path);
      setG({ ...g!, pending: false });
    } catch (e) {
      setError(e instanceof ApiError ? e.code : "network");
    }
    setBusy(false);
  };

  const view = () => {
    if (error) {
      const known = ERRORS[error];
      if (known) {
        const [title, body] = known(g?.name);
        return <Problem title={title} body={body} action={error === "not_found" ? <Button asChild><Link to="/groups">Enter a different code</Link></Button> : <BackButton to="/groups" variant="default">Back to my groups</BackButton>} />;
      }
      const [title, body] = error === "rate_limited"
        ? ["Too many tries. Wait a minute.", "You've tried a lot of invites in a short time. Wait a minute, then try again."]
        : ["We couldn't open this invite.", loadTrouble(error === "network" ? null : new ApiError(500, error, ""))];
      return <Problem title={title} body={body}
        action={<Button type="button" onClick={g ? join : load}>Try again</Button>} />;
    }

    if (!g)
      return (
        <div className="grid gap-4 mt-6" aria-busy="true" role="status">
          <span className="sr-only">Loading invite…</span>
          <Skeleton className="min-h-10 w-[70%]" />
          <Skeleton className="min-h-[220px] rounded-card" />
          <Skeleton className="min-h-[54px]" />
        </div>
      );

    const remote = g.groupType === "remote";
    return (
      <GiftTag className="mt-10" aria-labelledby="inv-h">
        <div className="grid gap-1">
          <p className="small">You're invited to</p>
          <h1 id="inv-h" className="text-3xl d:text-[3rem] [overflow-wrap:anywhere]">{g.name}</h1>
        </div>
        <dl className="facts">
          <div className="max-[520px]:col-span-2"><dt>Gift budget</dt><dd>{inr(g.budgetMin)} to {inr(g.budgetMax)}</dd></div>
          {remote && <div className="max-[520px]:col-span-2"><dt>Exchange</dt><dd>{TYPE_LINE.remote[0]}</dd><dd className="small font-medium">{TYPE_LINE.remote[1]}</dd></div>}
          <div className={remote ? "max-[520px]:col-span-2" : undefined}><dt>{remote ? "Gifts opened" : "Exchange date"}</dt><dd>{fmtDate(g.exchangeDate)}</dd><dd className="small font-medium">(<Countdown date={g.exchangeDate} />)</dd></div>
          {remote && <div className="max-[520px]:col-span-2"><dt>{g.revealMode === "none" ? "Game ends" : "Santas revealed"}</dt><dd>From {fmtDate(g.revealDate!)}</dd><dd className="small font-medium">When the organizer approves</dd></div>}
          <div className="col-span-2"><dt>Reveal</dt><dd className="small font-medium">{REVEAL_LINE[g.revealMode]}</dd></div>
          {g.openCards && <div className="col-span-2"><dt>Cards</dt><dd className="small font-medium">Open to everyone in the group, including your wishlist, country, address and phone number</dd></div>}
          <div className="col-span-2"><dt>Already in</dt><dd>{g.memberCount === 1 ? "1 person" : `${g.memberCount} people`}</dd></div>
        </dl>
        {refused?.code === "group_locked" ? (
          <>
            {/* The Join button that had focus is gone; land on the reason instead of the page body. */}
            <Alert role="alert" tabIndex={-1} ref={(el) => el?.focus()}><AlertDescription>{refused.message}</AlertDescription></Alert>
            <BackButton to="/groups" variant="default">Back to my groups</BackButton>
          </>
        ) : g.pending ? (
          <>
            <Badge variant="mint" className="justify-self-start">Request sent</Badge>
            {/* Focus moves here from the Join button that just went away. */}
            <p className="lede" role="status" tabIndex={-1} ref={(el) => el?.focus()}>An admin of {g.name} needs to approve you. Once they do, the group shows up in My groups.</p>
            <div className="flex flex-wrap gap-3 items-center">
              <BackButton to="/groups" variant="default">Back to my groups</BackButton>
              <Button variant="ghost" type="button" onClick={withdraw} disabled={busy}>{busy ? "Withdrawing…" : "Withdraw request"}</Button>
            </div>
          </>
        ) : g.drawState !== "revealed" ? (
          <>
            <p className="small">{g.drawState !== "open" ? "Names have been drawn. Once an admin approves you, you'll get someone to give to." : "An admin of the group approves new people before they join."} The group's admins will see your name and email.</p>
            <div className="grid gap-1 min-w-0">
              <Label htmlFor="country">Where should your gift be sent? (required)</Label>
              <select id="country" className={`${SELECT} aria-[invalid=true]:border-error`} value={country} required aria-invalid={noCountry} aria-describedby={noCountry ? "country-err country-help" : "country-help"}
                onChange={(e) => { setCountry(e.target.value); setNoCountry(false); }}>
                <option value="" disabled>Choose a country</option>
                {Object.entries(COUNTRY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              {noCountry && <p id="country-err" className="err-text">Choose a country first.</p>}
              <p id="country-help" className="text-sm text-muted">People are only matched within the same country.</p>
            </div>
            {refused && <Alert role="alert"><AlertDescription>{refused.message}</AlertDescription></Alert>}
            <Button type="button" className="py-2 [overflow-wrap:anywhere]" onClick={join} disabled={busy}>{busy ? "Sending…" : `Ask to join ${g.name}`}</Button>
          </>
        ) : (
          <>
            <Alert role="alert">
              <AlertTitle>{ERRORS.group_locked()[0]}</AlertTitle>
              <AlertDescription>{ERRORS.group_locked()[1]}</AlertDescription>
            </Alert>
            <BackButton to="/groups" variant="default">Back to my groups</BackButton>
          </>
        )}
      </GiftTag>
    );
  };
  return <Shell theme={theme}>{view()}</Shell>;
}
