import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, fmtDate, loadTrouble, type Me } from "../api";
import { Countdown } from "../components/Countdown";
import { tagClass } from "../components/GiftTag";
import { DeleteAccount, signOut, Topbar } from "../components/Topbar";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";

type Group = { id: string; name: string; role: string; drawState: "open" | "drawn" | "locked" | "revealed"; exchangeDate: string };
type Data = { me: Me; groups: Group[] };

const DRAW: Record<Group["drawState"], string> = { open: "Open", drawn: "Names drawn", locked: "Names drawn", revealed: "Revealed" };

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
    <div className={`grid gap-4 min-[520px]:grid-cols-2 ${wide ? "" : "d:grid-cols-1 d:sticky d:top-4"} self-start`}>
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
  return (
    <li className="min-w-0">
      <Link className={`${tagClass("still")} grow gap-2 pb-4 h-full`} to={`/g/${g.id}`}>
        <h3 className="text-lg [overflow-wrap:anywhere]">{g.name}</h3>
        <div className="flex flex-wrap gap-2">
          <Badge>{g.role === "admin" ? "You run it" : "Member"}</Badge>
          <Badge variant={g.drawState === "open" ? "default" : "mint"}>{DRAW[g.drawState]}</Badge>
        </div>
        <p className="muted">Gifts swapped on {fmtDate(g.exchangeDate)}, <Countdown date={g.exchangeDate} /></p>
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

  const top = (
    <Topbar>
      {data && (
        <div className="flex flex-wrap items-center justify-end gap-2 small">
          <span className="hidden min-[520px]:inline">Signed in as {data.me.name}</span>
          <Button variant="ghost" type="button" onClick={signOut}>Sign out</Button>
          <DeleteAccount />
        </div>
      )}
    </Topbar>
  );

  const shell = (body: ReactNode, busy?: boolean) => (
    <div className="app">
      {top}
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
          <div className="grid gap-4 min-[520px]:grid-cols-2 d:grid-cols-1 self-start">
            <Skeleton className="h-[180px] rounded-card" />
            <Skeleton className="h-[180px] rounded-card" />
          </div>
          <ul className="grid gap-10 d:grid-cols-2 d:gap-x-6 list-none m-0 p-0 pt-3">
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
          <ul className="grid gap-10 d:grid-cols-2 d:gap-x-6 list-none m-0 p-0 pt-3">
            {groups.map((g) => <GroupTag key={g.id} g={g} />)}
          </ul>
        </section>
      </div>
    </>,
  );
}
