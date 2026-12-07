import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { api, ApiError } from "../api";
import { Topbar } from "../components/Topbar";
import { Admin } from "./Admin";
import { Giftee } from "./Giftee";
import { MyCard } from "./MyCard";

export type Group = {
  id: string; name: string; code: string; budgetMin: number; budgetMax: number; houseRules: string;
  exchangeDate: string; timezone: string; revealAt: string; gameOn: boolean;
  drawState: "open" | "drawn" | "locked" | "revealed"; memberCount: number; role: "admin" | "member";
  certificate: { participants: number } | null;
};
/** What every tab gets: the group, and a way to re-read it after a change (draw, settings, reveal). */
export type TabProps = { group: Group; reload: () => void };

export function Group() {
  const { id = "", tab } = useParams();
  const [group, setGroup] = useState<Group | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const load = () => api<Group>("GET", `/api/groups/${id}`).then((g) => (setGroup(g), setError(null)), setError);
  useEffect(() => { setGroup(null); load(); }, [id]);
  // Opening a match can lock the draw server-side; re-read quietly on every tab switch.
  useEffect(() => { if (group) load(); }, [tab]);

  if (error)
    return (
      <main className="app">
        <Topbar />
        <section className="card errbox d:max-w-[62ch]" role="alert">
          <h1 className="text-xl max-w-none">{error.status === 404 ? "This group isn't here" : "We couldn't load this group"}</h1>
          <p className="muted">{error.status === 404 ? "It may have been deleted, or you aren't a member." : "Your connection may have dropped. Nothing was lost."}</p>
          {error.status === 404
            ? <Link className="btn btn--primary" to="/groups">Back to my groups</Link>
            : <button className="btn btn--primary" type="button" onClick={load}>Try again</button>}
        </section>
      </main>
    );

  if (!group)
    return (
      <main className="app" aria-busy="true" aria-label="Loading the group">
        <Topbar />
        <div className="skel h-12 w-full max-w-[520px]" />
        <div className="skel h-8 w-2/5" />
        <div className="skel h-[320px] rounded-card" />
      </main>
    );

  const drawn = group.drawState !== "open";
  const tabs: [string, string][] = [
    ["card", "My card"],
    ...(drawn ? [["giftee", "My giftee"], ["game", "Hint & Guess"]] as [string, string][] : []),
    ...(group.role === "admin" ? [["admin", "Admin"]] as [string, string][] : []),
  ];
  const current = tab ?? "card";
  if (!tabs.some(([k]) => k === current)) return <Navigate to={`/g/${id}`} replace />;
  const props = { group, reload: load };

  return (
    <main className="app">
      <Topbar><span className="pill max-w-[55vw] truncate block leading-8">{group.name}</span></Topbar>
      <nav className="tabbar" aria-label="Group sections">
        {tabs.map(([k, label]) => (
          <Link key={k} to={k === "card" ? `/g/${id}` : `/g/${id}/${k}`} aria-current={k === current ? "page" : undefined}>{label}</Link>
        ))}
      </nav>
      {current === "card" ? <MyCard key={id} {...props} />
        : current === "giftee" ? <Giftee key={id} {...props} />
        : current === "admin" ? <Admin key={id} {...props} />
        : (
          <section className="card grid gap-3 d:max-w-[62ch]">
            <h1 className="text-xl max-w-none">Hint &amp; Guess</h1>
            <p className="muted">Anonymous hints and guessing open here soon.</p>
          </section>
        )}
    </main>
  );
}
