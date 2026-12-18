import { Fragment, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, Check, CircleAlert, Crown, Flame, Gift, Shuffle, Snowflake, Sparkles, Star, TreePine } from "lucide-react";
import { api, fmtDate, loadTrouble, type Me } from "../api";
import { Countdown } from "../components/Countdown";
import { tagClass } from "../components/GiftTag";
import type { ThemeValue } from "../components/ThemePicker";
import { Topbar } from "../components/Topbar";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";

type Group = { id: string; name: string; role: string; drawState: "open" | "drawn" | "locked" | "revealed"; exchangeDate: string; groupType: "in_person" | "remote"; restricted: boolean; theme: ThemeValue; needsAttention: boolean };
type Data = { me: Me; groups: Group[] };

const STAGE: Record<Group["drawState"], { step: 1 | 2 | 3; label: string }> = {
  open: { step: 1, label: "Waiting for draw" },
  drawn: { step: 2, label: "Names drawn" },
  locked: { step: 2, label: "Names drawn" },
  revealed: { step: 3, label: "Revealed" },
};
const STEPS: { n: 1 | 2 | 3; todo: string; done: string }[] = [
  { n: 1, todo: "Draw", done: "Drawn" },
  { n: 2, todo: "Exchange", done: "Exchange" },
  { n: 3, todo: "Reveal", done: "Revealed" },
];
const THEME_ICONS: Record<ThemeValue, [typeof Gift, typeof Gift, typeof Gift]> = {
  hum: [Shuffle, Gift, Sparkles],
  christmas: [TreePine, Gift, Star],
  diwali: [Flame, Gift, Sparkles],
  winter: [Snowflake, Gift, Sparkles],
};

function CodeDoor() {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const code = String(new FormData(e.currentTarget).get("code")).trim().toUpperCase();
    if (!/^[A-Z0-9]{6}$/.test(code)) return setError("Codes are 6 letters and numbers, like K7MPQ2.");
    navigate(`/join/${code}`);
  };
  return (
    <section className="card door" aria-labelledby="code-h">
      <h2 id="code-h" className="text-xl max-w-none">Have a code?</h2>
      <form className="grid gap-2" onSubmit={submit} noValidate>
        <div className="flex gap-3 items-end">
          <div className="grid gap-1 min-w-0 flex-1">
            <Label htmlFor="code">6-character code</Label>
            <Input id="code" name="code" maxLength={6} autoComplete="off" autoCapitalize="characters" spellCheck={false}
              className="uppercase font-outlier" aria-invalid={!!error} aria-describedby={error ? "code-err" : undefined}
              onInput={() => setError("")} />
          </div>
          <Button variant="secondary" type="submit">Join</Button>
        </div>
        <p id="code-err" className="err-text min-h-[1.4em]" role="alert">{error}</p>
      </form>
    </section>
  );
}

function Doors({ wide }: { wide: boolean }) {
  return (
    <div className={`grid gap-4 min-[700px]:grid-cols-2 ${wide ? "" : "d:grid-cols-1 d:sticky d:top-4"} self-start`}>
      <section className="card door" aria-labelledby="start-h">
        <h2 id="start-h" className="text-xl max-w-none">Start a group</h2>
        <p className="muted">Set a budget and a date, then invite people.</p>
        <Button asChild><Link to="/groups/new">Create a group</Link></Button>
      </section>
      <CodeDoor />
    </div>
  );
}

function GroupTag({ g }: { g: Group }) {
  const stage = STAGE[g.drawState];
  return (
    <li className="min-w-0">
      <Link
        className={`${tagClass("still")} grow gap-3 pb-5 h-full no-underline hover:no-underline transition-[transform,box-shadow] duration-150 hover:[transform:rotate(0deg)_translateY(-2px)] focus-visible:[transform:rotate(0deg)_translateY(-2px)]`}
        data-group-theme={g.theme === "hum" ? undefined : g.theme}
        to={`/g/${g.id}`}
      >
        <div className="grid gap-1.5">
          {!g.restricted && g.role === "admin" && (
            <span className="inline-flex items-center gap-1 text-xs font-semibold uppercase tracking-wider text-muted">
              <Crown size={12} aria-hidden="true" />
              Organizer
            </span>
          )}
          <h3 className="text-xl font-semibold [overflow-wrap:anywhere]">{g.name}</h3>
          {g.needsAttention && (
            <span className="inline-flex items-center gap-1.5 self-start justify-self-start rounded-full px-2.5 py-1 text-xs font-semibold bg-[color-mix(in_oklab,var(--color-error)_14%,var(--color-card))] text-error border border-[color-mix(in_oklab,var(--color-error)_45%,transparent)]">
              <CircleAlert size={14} aria-hidden="true" />
              Needs attention
            </span>
          )}
        </div>

        {g.restricted ? (
          <Badge variant="coral" className="justify-self-start">Access restricted</Badge>
        ) : (
          <div className="grid gap-1.5 rounded-stock bg-paper-2 px-3 py-2.5 border border-rule" aria-label={`Stage: ${stage.label}`}>
            <div className="grid grid-cols-[28px_1fr_28px_1fr_28px] items-center gap-1" aria-hidden="true">
              {STEPS.map(({ n }, i) => {
                const isDone = n < stage.step || (n === 3 && stage.step === 3);
                const isNow = n === stage.step && !isDone;
                const Icon = n < stage.step ? Check : THEME_ICONS[g.theme][i];
                return (
                  <Fragment key={n}>
                    <span
                      className={`size-7 rounded-full grid place-items-center border-2 transition-colors ${
                        isDone
                          ? "bg-[var(--color-mint-deep)] border-[var(--color-mint-deep)] text-[var(--color-card)]"
                          : isNow
                            ? "bg-[var(--color-accent)] border-[var(--color-accent)] text-[var(--color-accent-ink)] shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-accent)_28%,transparent)]"
                            : "bg-card border-rule text-muted"
                      }`}
                    >
                      <Icon size={14} strokeWidth={2.4} />
                    </span>
                    {n < 3 && (
                      <span className={`h-1 rounded-full transition-colors ${stage.step > n ? "bg-[var(--color-mint-deep)]" : "bg-rule"}`} />
                    )}
                  </Fragment>
                );
              })}
            </div>
            <div className="grid grid-cols-3 text-xs">
              {STEPS.map(({ n, todo, done }) => {
                const isDone = n < stage.step || (n === 3 && stage.step === 3);
                const isNow = n === stage.step && !isDone;
                return (
                  <span
                    key={n}
                    className={`truncate ${n === 2 ? "text-center" : n === 3 ? "text-right" : ""} ${
                      isNow ? "font-bold text-ink" : isDone ? "font-semibold text-ink-2" : "text-muted"
                    }`}
                  >
                    {isDone ? done : todo}
                  </span>
                );
              })}
            </div>
          </div>
        )}

        <div className="mt-auto flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-stock bg-paper-2 px-3 py-2 text-sm text-ink-2">
          <span>
            {g.groupType === "remote" ? "Opens" : "Swaps"} <strong className="font-semibold text-ink">{fmtDate(g.exchangeDate)}</strong>
          </span>
          <span className="inline-flex items-center gap-1 text-muted">
            <Countdown date={g.exchangeDate} />
            <ArrowRight size={14} aria-hidden="true" />
          </span>
        </div>
      </Link>
    </li>
  );
}

export function Groups() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState<unknown>(false);
  const load = () => {
    setFailed(false);
    setData(null);
    Promise.all([api<Me>("GET", "/api/me"), api<Group[]>("GET", "/api/groups")]).then(
      ([me, groups]) => setData({ me, groups }),
      (e) => setFailed(e),
    );
  };
  useEffect(load, []);
  useEffect(() => { document.title = "My groups · Secret Santa"; }, []);

  const shell = (body: ReactNode, busy?: boolean) => (
    <div className="app">
      <Topbar />
      <main id="main" tabIndex={-1} className="grid gap-(--space-lg) min-w-0" aria-busy={busy} aria-label={busy ? "Loading your groups" : undefined}>{body}</main>
    </div>
  );

  if (failed)
    return shell(
      <Alert variant="error" role="alert" className="d:max-w-[62ch]">
        <h1 className="text-xl max-w-none">We couldn't load your groups</h1>
        <p className="muted">{loadTrouble(failed)}</p>
        <Button type="button" onClick={load}>Try again</Button>
      </Alert>,
    );

  if (!data)
    return shell(
      <>
        <Skeleton className="h-8 w-3/5" />
        <div className="grid gap-10 d:grid-cols-[360px_minmax(0,1fr)]">
          <div className="grid gap-4 min-[700px]:grid-cols-2 d:grid-cols-1 self-start">
            <Skeleton className="h-[180px] rounded-card" />
            <Skeleton className="h-[180px] rounded-card" />
          </div>
          <ul className="grid gap-x-6 gap-y-14 min-[700px]:grid-cols-2 list-none m-0 p-0 pt-3 pe-2">
            {[0, 1].map((i) => (
              <li key={i} className={`${tagClass("still")} gap-2 pb-4`}>
                <Skeleton className="h-6 w-[55%]" />
                <Skeleton className="w-4/5" />
                <Skeleton className="w-2/5" />
              </li>
            ))}
          </ul>
        </div>
      </>,
      true,
    );

  const { me, groups } = data;
  if (!groups.length)
    return shell(
      <>
        <h1 className="max-w-none">Welcome, {me.name}</h1>
        <div className="d:max-w-[760px]"><Doors wide /></div>
      </>,
    );

  return shell(
    <>
      <h1 className="max-w-none">What would you like to do?</h1>
      <div className="grid gap-10 d:grid-cols-[360px_minmax(0,1fr)]">
        <Doors wide={false} />
        <section className="grid gap-3 content-start" aria-labelledby="yours-h">
          <h2 id="yours-h" className="max-w-none">Your groups</h2>
          <ul className="grid gap-x-6 gap-y-14 min-[700px]:grid-cols-2 list-none m-0 p-0 pt-3 pe-2">
            {groups.map((g) => <GroupTag key={g.id} g={g} />)}
          </ul>
        </section>
      </div>
    </>,
  );
}
