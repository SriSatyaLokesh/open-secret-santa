import { useEffect, useState } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { api, ApiError, loadTrouble } from "../api";
import { Topbar } from "../components/Topbar";
import { useGroupTheme, type ThemeValue } from "../components/ThemePicker";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Admin } from "./Admin";
import { Giftee } from "./Giftee";
import { MyCard } from "./MyCard";
import { Shared } from "./Shared";
import Thread from "./Thread";

export type Group = {
  id: string; name: string; code: string; budgetMin: number; budgetMax: number; houseRules: string;
  exchangeDate: string; timezone: string; revealAt: string; gameOn: boolean; revealMode: "private" | "party" | "none"; theme: ThemeValue;
  drawState: "open" | "drawn" | "locked" | "revealed"; memberCount: number; role: "admin" | "member";
  certificate: { participants: number } | null;
};
/** What every tab gets: the group, and a way to re-read it after a change (draw, settings, reveal). */
export type TabProps = { group: Group; reload: () => Promise<unknown> | void };

const LABELS: Record<string, string> = { card: "My card", shared: "Shared", giftee: "My giftee", game: "Hint & Guess", reveal: "Reveal", admin: "Admin" };

/** The group's sections. Reveal is its own route (/g/:id/reveal), so it shares this bar. */
const tabsFor = (g: Pick<Group, "drawState" | "role">) => [
  "card",
  "shared",
  ...(g.drawState !== "open" ? ["giftee", "game", "reveal"] : []),
  ...(g.role === "admin" ? ["admin"] : []),
];

export function GroupTabs({ group, current }: { group: Pick<Group, "id" | "drawState" | "role">; current: string }) {
  return (
    <nav className="tabbar" aria-label="Group sections">
      {tabsFor(group).map((k) => (
        <Link key={k} to={k === "card" ? `/g/${group.id}` : `/g/${group.id}/${k}`} aria-current={k === current ? "page" : undefined}>{LABELS[k]}</Link>
      ))}
    </nav>
  );
}

/** The group's name in the top bar, after the wordmark. Wraps rather than truncates (WCAG 1.4.10). */
export const GroupLink = ({ id, name }: { id: string; name: string }) => (
  <Link className="inline-flex items-center min-w-0 min-h-11 text-sm min-[520px]:text-base font-medium text-muted leading-tight no-underline hover:underline hover:text-ink [overflow-wrap:anywhere]" to={`/g/${id}`}>{name}</Link>
);

export function Group() {
  const { id = "", tab } = useParams();
  const [group, setGroup] = useState<Group | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  useGroupTheme(group?.theme);
  const load = () => api<Group>("GET", `/api/groups/${id}`).then((g) => (setGroup(g), setError(null)), setError);
  useEffect(() => { setGroup(null); load(); }, [id]);
  // Opening a match can lock the draw server-side; re-read quietly on every tab switch.
  useEffect(() => { if (group) load(); }, [tab]);
  useEffect(() => {
    document.title = `${error ? "Group unavailable" : group ? `${LABELS[tab ?? "card"] ?? "My card"} · ${group.name}` : "Loading group"} · Secret Santa`;
  }, [group, tab, error]);

  if (error)
    return (
      <div className="app">
        <Topbar />
        <main id="main" tabIndex={-1} className="grid gap-(--space-lg) min-w-0">
          <Alert variant="error" role="alert" className="d:max-w-[62ch]">
            <h1 className="text-xl max-w-none">{error.status === 404 ? "This group isn't here" : "We couldn't load this group"}</h1>
            <p className="muted">{error.status === 404 ? "It may have been deleted, or you aren't a member." : loadTrouble(error)}</p>
            {error.status === 404
              ? <Button asChild><Link to="/groups">Back to my groups</Link></Button>
              : <Button type="button" onClick={load}>Try again</Button>}
          </Alert>
        </main>
      </div>
    );

  if (!group)
    return (
      <div className="app">
        <Topbar />
        <main id="main" tabIndex={-1} className="grid gap-(--space-lg) min-w-0" aria-busy="true" aria-label="Loading the group">
          <Skeleton className="h-12 w-full max-w-[520px]" />
          <Skeleton className="h-8 w-2/5" />
          <Skeleton className="h-[320px] rounded-card" />
        </main>
      </div>
    );

  const current = tab ?? "card";
  if (!tabsFor(group).includes(current)) return <Navigate to={`/g/${id}`} replace />;
  const props = { group, reload: load };

  return (
    <div className="app">
      <Topbar><GroupLink id={id} name={group.name} /></Topbar>
      <main id="main" tabIndex={-1} className="grid gap-(--space-lg) min-w-0">
        <GroupTabs group={group} current={current} />
        {current === "card" ? <MyCard key={id} {...props} />
          : current === "shared" ? <Shared key={id} {...props} />
          : current === "giftee" ? <Giftee key={id} {...props} />
          : current === "admin" ? <Admin key={id} {...props} />
          : <Thread key={id} groupId={id} />}
      </main>
    </div>
  );
}
