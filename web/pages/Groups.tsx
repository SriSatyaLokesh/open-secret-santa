import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api, fmtDate, type Me } from "../api";
import { Countdown } from "../components/Countdown";
import { tagClass } from "../components/GiftTag";
import { DeleteAccount, signOut, Topbar } from "../components/Topbar";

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
          <div className="field flex-1">
            <label htmlFor="code">6-character code</label>
            <input id="code" name="code" maxLength={6} autoComplete="off" autoCapitalize="characters" spellCheck={false}
              className="uppercase font-outlier" aria-invalid={!!error} aria-describedby={error ? "code-err" : undefined}
              onInput={() => setError("")} />
          </div>
          <button className="btn" type="submit">Join</button>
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
        <Link className="btn btn--primary" to="/groups/new">Create a group</Link>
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
          <span className="pill">{g.role === "admin" ? "You run it" : "Member"}</span>
          <span className={`pill ${g.drawState === "open" ? "" : "pill--mint"}`}>{DRAW[g.drawState]}</span>
        </div>
        <p className="muted">Gifts swapped on {fmtDate(g.exchangeDate)}, <Countdown date={g.exchangeDate} /></p>
      </Link>
    </li>
  );
}

export function Groups() {
  const [data, setData] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  const load = () => {
    setFailed(false);
    setData(null);
    Promise.all([api<Me>("GET", "/api/me"), api<Group[]>("GET", "/api/groups")]).then(
      ([me, groups]) => setData({ me, groups }),
      () => setFailed(true),
    );
  };
  useEffect(load, []);

  const top = (
    <Topbar>
      {data && (
        <div className="flex flex-wrap items-center justify-end gap-2 small">
          <span className="hidden min-[520px]:inline">Signed in as {data.me.name}</span>
          <button className="quiet" type="button" onClick={signOut}>Sign out</button>
          <DeleteAccount />
        </div>
      )}
    </Topbar>
  );

  if (failed)
    return (
      <main className="app">
        {top}
        <section className="card errbox d:max-w-[62ch]" role="alert">
          <h1 className="text-xl max-w-none">We couldn't load your groups</h1>
          <p className="muted">Your connection may have dropped. Nothing was lost.</p>
          <button className="btn btn--primary" type="button" onClick={load}>Try again</button>
        </section>
      </main>
    );

  if (!data)
    return (
      <main className="app" aria-busy="true" aria-label="Loading your groups">
        {top}
        <div className="skel h-8 w-3/5" />
        <div className="grid gap-10 d:grid-cols-[360px_minmax(0,1fr)]">
          <div className="grid gap-4 min-[520px]:grid-cols-2 d:grid-cols-1 self-start">
            <div className="skel h-[180px] rounded-card" />
            <div className="skel h-[180px] rounded-card" />
          </div>
          <ul className="grid gap-10 d:grid-cols-2 d:gap-x-6 list-none m-0 p-0 pt-3">
            {[0, 1].map((i) => (
              <li key={i} className={`${tagClass("still")} gap-2 pb-4`}>
                <div className="skel h-6 w-[55%]" />
                <div className="skel w-4/5" />
                <div className="skel w-2/5" />
              </li>
            ))}
          </ul>
        </div>
      </main>
    );

  const { me, groups } = data;
  if (!groups.length)
    return (
      <main className="app">
        {top}
        <h1 className="max-w-none">Welcome, {me.name}</h1>
        <div className="d:max-w-[760px]"><Doors wide /></div>
      </main>
    );

  return (
    <main className="app">
      {top}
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
    </main>
  );
}
