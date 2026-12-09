import { useEffect, useRef, useState, type FormEvent, type ReactNode, type RefObject } from "react";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { api, ApiError, capMessage, fmtDate, inr, loadTrouble } from "../api";
import { Countdown } from "../components/Countdown";
import { GiftTag } from "../components/GiftTag";
import { REVEAL_LINE, type RevealModeValue } from "../components/RevealMode";
import { Topbar } from "../components/Topbar";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

type Preview = { name: string; budgetMin: number; budgetMax: number; exchangeDate: string; memberCount: number; drawState: string; revealMode: RevealModeValue; member: boolean; id?: string };
type Project = { id: string; name: string };
// Steps live in history state, so the browser's Back button walks back through them.
// drawn: joined after the draw, so projects and sitting out are already fixed; those parts are skipped.
type Step = { step: 0 | 1 | 2 | 3; id?: string; name?: string; sitOut?: boolean; drawn?: boolean };

const STEPS = ["Join", "Projects", "First wish"];

const ERRORS: Record<string, (name?: string) => [string, string]> = {
  not_found: () => ["We couldn't find that invite.", "The code may have a typo. Check it with whoever invited you."],
  group_locked: () => ["This group has already drawn names.", "Ask the organizer to add you next time."],
  group_full: (name) => ["This group is full.", `${name ?? "This group"} has reached its limit of 100 people. Ask the organizer if someone can make room.`],
};

/** The step's heading takes focus when the step changes, so screen readers hear the new question. */
function useFocusHeading(step: number) {
  const ref = useRef<HTMLHeadingElement>(null);
  useEffect(() => { if (step > 0) ref.current?.focus(); }, [step]);
  return ref;
}

function Shell({ step, children }: { step: number; children: ReactNode }) {
  const navigate = useNavigate();
  return (
    <div className="app">
      {step === 1 || step === 2 ? (
        <div className="topbar justify-start w-full max-w-[640px] mx-auto">
          <Button variant="ghost" className="-ms-2" type="button" onClick={() => navigate(-1)}>Back</Button>
          <ol className="steps flex-1" aria-hidden="true">
            {STEPS.map((s, i) => <li key={s} data-s={i < step ? "done" : i === step ? "now" : ""} />)}
          </ol>
        </div>
      ) : <Topbar />}
      <main id="main" tabIndex={-1} className="grid w-full max-w-[640px] mx-auto">{children}</main>
    </div>
  );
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

const StepLabel = ({ n }: { n: number }) => <p id="step-label" className="small">Step {n + 1} of 3: {STEPS[n]}</p>;

export function Join() {
  const { code = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const s: Step = location.state ?? { step: 0 };
  // Joining replaces the invite entry: Back from the next step must not land on an invite that now redirects to the group.
  const go = (next: Step, replace = false) => navigate(location.pathname, { state: next, replace });
  const heading = useFocusHeading(s.step);
  const title = s.step === 0 ? "Join a group" : s.step === 3 ? "You're in" : STEPS[s.step];
  useEffect(() => { document.title = `${title} · Secret Santa`; }, [title]);

  if (s.step === 1 && s.id) return <Shell step={1}><ProjectsStep id={s.id} heading={heading} onDone={() => go({ ...s, step: 2 })} /></Shell>;
  if (s.step === 2 && s.id) return <Shell step={2}><WishStep id={s.id} heading={heading} drawn={s.drawn} onDone={(sitOut) => go({ ...s, step: 3, sitOut })} /></Shell>;
  if (s.step === 3 && s.id)
    return (
      <Shell step={3}>
        <GiftTag variant="coral" className="mt-10">
          <Badge variant="mint">{s.sitOut ? "You are sitting out" : "You are in"}</Badge>
          <h1 ref={heading} tabIndex={-1} className="text-3xl [overflow-wrap:anywhere]">{s.sitOut ? "Maybe next year." : `Welcome to ${s.name}.`}</h1>
          <p className="lede">{s.sitOut
            ? "Nobody can see that you are sitting out. You can change your mind before the draw."
            : s.drawn ? "You can edit your card and wishlist any time from the group." : "You can edit your card and wishlist any time before names are drawn."}</p>
          <Button asChild><Link to={`/g/${s.id}`}>Go to the group</Link></Button>
        </GiftTag>
      </Shell>
    );
  return <Shell step={0}><InviteStep code={code} onJoined={(id, name, drawn) => go({ step: drawn ? 2 : 1, id, name, drawn }, true)} /></Shell>;
}

function InviteStep({ code, onJoined }: { code: string; onJoined: (id: string, name: string, drawn: boolean) => void }) {
  const [g, setG] = useState<Preview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refused, setRefused] = useState<ApiError | null>(null); // a late join the server turned down, in its own words
  const [busy, setBusy] = useState(false);
  const navigate = useNavigate();
  const load = () => {
    setError(null);
    api<Preview>("GET", `/api/join/${encodeURIComponent(code)}`).then(
      (p) => (p.member ? navigate(`/g/${p.id}`, { replace: true }) : setG(p)),
      (e) => setError(e instanceof ApiError ? e.code : "network"),
    );
  };
  useEffect(load, [code]);

  const join = async () => {
    setBusy(true);
    setRefused(null);
    try {
      const { id } = await api<{ id: string }>("POST", `/api/join/${encodeURIComponent(code)}`);
      onJoined(id, g!.name, g!.drawState !== "open");
    } catch (e) {
      // After the draw the server says why (too close to the swap, nobody left to splice in, or a race).
      if (e instanceof ApiError && g!.drawState !== "open" && (e.code === "group_locked" || e.code === "conflict")) setRefused(e);
      else setError(e instanceof ApiError ? e.code : "network");
      setBusy(false);
    }
  };

  if (error) {
    const known = ERRORS[error];
    if (known) {
      const [title, body] = known(g?.name);
      return <Problem title={title} body={body} action={<Button asChild><Link to="/groups">{error === "not_found" ? "Enter a different code" : "Back to my groups"}</Link></Button>} />;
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

  return (
    <GiftTag className="mt-10" aria-labelledby="inv-h">
      <div className="grid gap-1">
        <p className="small">You're invited to</p>
        <h1 id="inv-h" className="text-3xl d:text-[3rem] [overflow-wrap:anywhere]">{g.name}</h1>
      </div>
      <dl className="facts">
        <div className="max-[520px]:col-span-2"><dt>Gift budget</dt><dd>{inr(g.budgetMin)} to {inr(g.budgetMax)}</dd></div>
        <div><dt>Exchange date</dt><dd>{fmtDate(g.exchangeDate)}</dd><dd className="small font-medium">(<Countdown date={g.exchangeDate} />)</dd></div>
        <div className="col-span-2"><dt>Reveal</dt><dd className="small font-medium">{REVEAL_LINE[g.revealMode]}</dd></div>
        <div className="col-span-2"><dt>Already in</dt><dd>{g.memberCount === 1 ? "1 person" : `${g.memberCount} people`}</dd></div>
      </dl>
      {refused?.code === "group_locked" ? (
        <>
          {/* The Join button that had focus is gone; land on the reason instead of the page body. */}
          <Alert role="alert" tabIndex={-1} ref={(el) => el?.focus()}><AlertDescription>{refused.message}</AlertDescription></Alert>
          <Button asChild><Link to="/groups">Back to my groups</Link></Button>
        </>
      ) : g.drawState !== "revealed" ? (
        <>
          {g.drawState !== "open" && <p className="small">Names have been drawn. You'll get someone to give to straight away.</p>}
          {refused && <Alert role="alert"><AlertDescription>{refused.message}</AlertDescription></Alert>}
          <Button type="button" onClick={join} disabled={busy}>{busy ? "Joining…" : `Join ${g.name}`}</Button>
        </>
      ) : (
        <>
          <Alert role="alert">
            <AlertTitle>{ERRORS.group_locked()[0]}</AlertTitle>
            <AlertDescription>{ERRORS.group_locked()[1]}</AlertDescription>
          </Alert>
          <Button asChild><Link to="/groups">Back to my groups</Link></Button>
        </>
      )}
    </GiftTag>
  );
}

type StepProps = { id: string; heading: RefObject<HTMLHeadingElement | null> };

function ProjectsStep({ id, heading, onDone }: StepProps & { onDone: () => void }) {
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = () => {
    setError("");
    Promise.all([api<Project[]>("GET", `/api/groups/${id}/projects`), api<{ projects: string[] }>("GET", `/api/groups/${id}/me`)]).then(
      ([all, me]) => { setProjects(all); setPicked(me.projects); },
      () => setError("We couldn't load the project list."),
    );
  };
  useEffect(load, [id]);

  const add = async () => {
    const name = draft.trim();
    if (!name || projects === null) return;
    try {
      const p = await api<Project>("POST", `/api/groups/${id}/projects`, { name });
      setProjects((ps) => (ps!.some((x) => x.id === p.id) ? ps! : [...ps!, p]));
      setPicked((ids) => (ids.includes(p.id) ? ids : [...ids, p.id]));
      setDraft("");
      setError("");
    } catch (e) {
      setError(capMessage(e) ?? "That project didn't save. Try adding it again.");
    }
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await api("PUT", `/api/groups/${id}/me`, { projects: picked });
      onDone();
    } catch (e) {
      setError(capMessage(e) ?? "Your projects didn't save. Try again, or skip for now.");
      setBusy(false);
    }
  };

  return (
    <GiftTag variant="still" className="mt-10">
      <form className="grid gap-4" onSubmit={submit}>
        <StepLabel n={1} />
        <h1 ref={heading} tabIndex={-1} className="text-3xl" aria-describedby="step-label">Who have you worked with?</h1>
        <p className="lede">Your Santa will most likely be someone you've worked with.</p>
        {projects === null && !error ? (
          <div className="flex flex-wrap gap-2" aria-busy="true" role="status">
            <span className="sr-only">Loading projects…</span>
            {[40, 28, 34].map((w) => <Skeleton key={w} className="h-11" style={{ width: `${w}%` }} />)}
          </div>
        ) : projects && (
          <fieldset className="grid gap-2 m-0 p-0 border-0 min-w-0">
            <legend className="small mb-2">Projects you've worked on</legend>
            {projects.length === 0 && <p className="small">No projects yet. Add the first one below.</p>}
            <ToggleGroup type="multiple" variant="chip" value={picked} onValueChange={setPicked}>
              {projects.map((p) => <ToggleGroupItem key={p.id} value={p.id}>{p.name}</ToggleGroupItem>)}
            </ToggleGroup>
          </fieldset>
        )}
        <div className="flex gap-2 items-end">
          <div className="grid gap-1 min-w-0 flex-1">
            <Label htmlFor="np">Not listed? Add a project</Label>
            <Input id="np" value={draft} maxLength={60} autoComplete="off" placeholder="Project name" aria-describedby="np-help"
              onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); add(); } }} />
          </div>
          <Button variant="secondary" size="sm" type="button" onClick={add} disabled={projects === null}>Add</Button>
        </div>
        <p id="np-help" className="small">New projects join the list for everyone in the group.</p>
        {error && (
          <p className="err-text" role="alert">{error} {projects === null && <Button variant="ghost" type="button" onClick={load}>Try again</Button>}</p>
        )}
        <div className="flex flex-wrap gap-3 items-center">
          <Button className="flex-[1_1_200px]" type="submit" disabled={busy || projects === null}>{busy ? "Saving…" : "Continue"}</Button>
          <Button variant="ghost" type="button" onClick={onDone}>Skip for now</Button>
        </div>
      </form>
    </GiftTag>
  );
}

function WishStep({ id, heading, drawn, onDone }: StepProps & { drawn?: boolean; onDone: (sitOut: boolean) => void }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const d = new FormData(e.currentTarget);
    const title = String(d.get("title")).trim(), about = String(d.get("about")).trim(), sitOut = d.get("sitOut") === "on";
    const price = String(d.get("price")).trim();
    setBusy(true);
    setError("");
    try {
      // ponytail: a failed second call after a successful wish could add the wish twice on retry; fine for one first wish.
      if (title) await api("POST", `/api/groups/${id}/wishlist`, { title, price: price ? Number(price) : null });
      if (about || sitOut) await api("PUT", `/api/groups/${id}/me`, { ...(about && { card: { about } }), ...(sitOut && { sitOut }) });
      onDone(sitOut);
    } catch (e) {
      setError(e instanceof ApiError && e.code === "invalid_input"
        ? "Check the price: whole rupees only, like 500."
        : capMessage(e) ?? "That didn't save. Try again, or skip for now.");
      setBusy(false);
    }
  };
  return (
    <GiftTag variant="still" className="mt-10">
      <form className="grid gap-4" onSubmit={submit}>
        <StepLabel n={2} />
        <h1 ref={heading} tabIndex={-1} className="text-3xl" aria-describedby="step-label">Any wish to start?</h1>
        <p className="lede">One idea is enough, or a line about you. {drawn ? "Your Santa can see it straight away." : "Your Santa only sees it after names are drawn."}</p>
        <div className="grid grid-cols-[1fr_120px] gap-3">
          <div className="grid gap-1 min-w-0">
            <Label htmlFor="wt">What would you like?</Label>
            <Input id="wt" name="title" maxLength={120} autoComplete="off" placeholder="A paperback" />
          </div>
          <div className="grid gap-1 min-w-0">
            <Label htmlFor="wp">Rough price (₹)</Label>
            <Input id="wp" name="price" type="number" inputMode="numeric" min={0} step={1} />
          </div>
        </div>
        <div className="grid gap-1 min-w-0">
          <Label htmlFor="about">Or tell your Santa about you</Label>
          <Textarea id="about" name="about" maxLength={1000} placeholder="Plays badminton on Sundays. Loves anything with elephants." />
        </div>
        {!drawn && (
          <Label className="flex gap-3 items-start min-h-11 cursor-pointer text-base text-ink">
            <Checkbox name="sitOut" />
            <span><b className="block font-semibold">Sit this one out</b><span className="small">Private. Nobody in the group sees who is sitting out.</span></span>
          </Label>
        )}
        {error && <p className="err-text" role="alert">{error}</p>}
        <div className="flex flex-wrap gap-3 items-center">
          <Button className="flex-[1_1_200px]" type="submit" disabled={busy}>{busy ? "Saving…" : "Finish setup"}</Button>
          <Button variant="ghost" type="button" onClick={() => onDone(false)}>Skip for now</Button>
        </div>
      </form>
    </GiftTag>
  );
}
