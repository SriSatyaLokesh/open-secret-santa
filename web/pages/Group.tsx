import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, Navigate, useParams } from "react-router-dom";
import { api, ApiError, loadTrouble } from "../api";
import { GroupShell } from "../components/GroupShell";
import { useGroupTheme, type ThemeValue } from "../components/ThemePicker";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { BackButton } from "../components/BackButton";
import { Skeleton } from "@/components/ui/skeleton";
import { Gift, KeyRound, LayoutDashboard, Mail, MessageCircleQuestion, Settings as SettingsIcon, ShieldAlert, Tag, Users, type LucideIcon } from "lucide-react";
import { Admins } from "./admin/Admins";
import { Members } from "./admin/Members";
import { Moderation } from "./admin/Moderation";
import { Overview } from "./admin/Overview";
import { Settings } from "./admin/Settings";
import { Giftee } from "./Giftee";
import { MyCard } from "./MyCard";
import { Shared } from "./Shared";
import Thread from "./Thread";

export type Group = {
  id: string; name: string; code: string; budgetMin: number; budgetMax: number; houseRules: string;
  exchangeDate: string; timezone: string; revealAt: string; gameOn: boolean; revealMode: "private" | "party" | "none"; theme: ThemeValue;
  drawState: "open" | "drawn" | "locked" | "revealed"; memberCount: number; role: "admin" | "member";
  certificate: { participants: number } | null;
  groupType: "in_person" | "remote"; revealDate: string | null; graceDays: number; hintsAt: string | null; lateAt: string;
  /** False for groups made before results were added to the party reveal. */
  showGuesses: boolean;
  /** An admin opened every card to the whole group, whatever each member chose. */
  openCards: boolean;
  cardsOpenedAt: string | null;
  /** Only between the draw and the reveal, and only when everyone will see the results. */
  guessed: { found: number; total: number } | null;
};
/** What every tab gets: the group, and a way to re-read it after a change (draw, settings, reveal). */
export type TabProps = { group: Group; reload: () => Promise<unknown> | void };

const LABELS: Record<string, string> = { card: "My card", shared: "Shared", giftee: "My giftee", game: "Hint & Guess", reveal: "Reveal" };
const ICONS: Record<string, LucideIcon> = { card: Tag, shared: Users, giftee: Gift, game: MessageCircleQuestion, reveal: Mail };

/** The group's sections. Reveal is its own route (/g/:id/reveal), so it shares this bar. */
const tabsFor = (g: Pick<Group, "drawState">) => [
  "card",
  "shared",
  ...(g.drawState !== "open" ? ["giftee", "game", "reveal"] : []),
];

export type AdminSection = "overview" | "members" | "settings" | "moderation" | "admins";
const SECTIONS: Record<AdminSection, [string, typeof Users]> = {
  overview: ["Overview", LayoutDashboard], members: ["Members", Users], settings: ["Settings", SettingsIcon], moderation: ["Moderation", ShieldAlert], admins: ["Admins", KeyRound],
};
const isSection = (s: string): s is AdminSection => Object.hasOwn(SECTIONS, s);

/** Admins only: Member | Admin. aria-current="true", not "page": each link opens a mode, not necessarily this page. */
function ModeSwitch({ id, admin }: { id: string; admin: boolean }) {
  return (
    <nav className="modeswitch" aria-label="View">
      <Link to={`/g/${id}`} aria-current={admin ? undefined : "true"}>Member</Link>
      <Link to={`/g/${id}/admin`} aria-current={admin ? "true" : undefined}>Admin</Link>
    </nav>
  );
}

/** A strip of section links. On a phone it scrolls sideways, so bring the current one into view: the strip only, never the page, and with no animation. */
function TabBar({ current, label, className = "", children }: { current: string; label: string; className?: string; children: ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = ref.current!, tab = nav.querySelector('[aria-current="page"]')?.getBoundingClientRect(), box = nav.getBoundingClientRect();
    if (tab && (tab.left < box.left || tab.right > box.right)) nav.scrollLeft += tab.left - box.left - (box.width - tab.width) / 2;
  }, [current]);
  return <nav ref={ref} className={`tabbar ${className}`} aria-label={label}>{children}</nav>;
}

export function GroupTabs({ group, current }: { group: Pick<Group, "id" | "drawState" | "role">; current: string }) {
  return (
    <TabBar current={current} label="Group sections">
      {tabsFor(group).map((k) => {
        const Icon = ICONS[k];
        return <Link key={k} to={k === "card" ? `/g/${group.id}` : `/g/${group.id}/${k}`} aria-current={k === current ? "page" : undefined}><Icon aria-hidden="true" size={22} />{LABELS[k]}</Link>;
      })}
    </TabBar>
  );
}

type HeadFields = Pick<Group, "id" | "name" | "drawState" | "role">;
const heads = new Map<string, HeadFields>();
/**
 * What the header shows, from the group's data once it is here, else what this page last knew of the group:
 * Group and Reveal are separate routes, so the header would otherwise collapse for the load. A failed load shows none.
 */
export function useGroupHead(group: HeadFields | null | undefined, id: string, failed: boolean): HeadFields | undefined {
  useEffect(() => { if (group) heads.set(group.id, { id: group.id, name: group.name, drawState: group.drawState, role: group.role }); }, [group?.id, group?.name, group?.drawState, group?.role]);
  return group ?? (failed ? undefined : heads.get(id));
}

/** The group's name, and for admins the Member | Admin switch beside it. `admin`: the admin view is open. */
export const GroupName = ({ group, admin = false }: { group: Pick<Group, "id" | "name" | "role">; admin?: boolean }) => (
  <>
    <GroupLink id={group.id} name={group.name} />
    {group.role === "admin" && <ModeSwitch id={group.id} admin={admin} />}
  </>
);

/** The group's name in the top bar, after the wordmark. Wraps rather than truncates (WCAG 1.4.10). */
export const GroupLink = ({ id, name }: { id: string; name: string }) => (
  <Link className="gname inline-flex items-center min-w-0 max-w-full min-h-11 text-sm min-[520px]:text-base font-semibold text-ink leading-tight no-underline rounded-[22px] px-4 py-1 bg-card shadow-[var(--shadow-card)] hover:shadow-[var(--shadow-card),0_0_0_2px_var(--color-edge)] [overflow-wrap:anywhere]" to={`/g/${id}`}>{name}</Link>
);

/** Member tabs at /g/:id/:tab?, or with `admin`, the admin dashboard at /g/:id/admin/:section?. */
export function Group({ admin = false }: { admin?: boolean }) {
  const { id: raw = "", tab, section: asked } = useParams();
  const id = encodeURIComponent(raw); // a crafted link can't steer API calls to another path (/g/..%2F..%2Fme)
  const section: AdminSection = asked && isSection(asked) ? asked : "overview";
  const [group, setGroup] = useState<Group | null>(null);
  const [error, setError] = useState<ApiError | null>(null);
  const theme = useGroupTheme(group?.id === raw ? group.theme : undefined, id);
  const head = useGroupHead(group, id, !!error);
  const current = tab ?? "card";
  const load = () => api<Group>("GET", `/api/groups/${id}`).then((g) => (setGroup(g), setError(null)), setError);
  useEffect(() => { setGroup(null); load(); }, [id]);
  // Opening a match can lock the draw server-side; re-read quietly on every tab switch.
  useEffect(() => { if (group) load(); }, [tab, admin, section]);
  useEffect(() => {
    const where = admin ? `${SECTIONS[section][0]} · Admin` : LABELS[tab ?? "card"] ?? "My card";
    document.title = `${error ? "Group unavailable" : group ? `${where} · ${group.name}` : "Loading group"} · Secret Santa`;
  }, [group, tab, admin, section, error]);

  if (error)
    return (
      <GroupShell theme={theme}>
        <Alert variant="error" role="alert" className="d:max-w-[62ch]">
          <h1 className="text-xl max-w-none">{error.code === "restricted" ? "Your access to this group is restricted" : error.status === 404 ? "This group isn't here" : "We couldn't load this group"}</h1>
          <p className="muted">{error.code === "restricted" ? "An admin of this group has restricted your access. Ask them if you think this is a mistake." : error.status === 404 ? "It may have been deleted, or you aren't a member." : loadTrouble(error)}</p>
          {error.status === 404 || error.code === "restricted"
            ? <BackButton to="/groups" variant="default" className="">Back to my groups</BackButton>
            : <Button type="button" onClick={load}>Try again</Button>}
        </Alert>
      </GroupShell>
    );

  // Loading shows the remembered header, if there is one; the body keeps its skeleton.
  const name = head && <GroupName group={{ ...head, id }} admin={admin} />;
  const nav = head && (admin && head.role === "admin" ? undefined : <GroupTabs group={{ ...head, id }} current={admin ? "" : current} />);

  if (!group)
    return (
      <GroupShell theme={theme} name={name} nav={nav} busy>
        <Skeleton className="h-12 w-full max-w-[520px]" />
        <Skeleton className="h-8 w-2/5" />
        <Skeleton className="h-[320px] rounded-card" />
      </GroupShell>
    );

  const props = { group, reload: load };
  if (admin) {
    if (asked && !isSection(asked)) return <Navigate to={`/g/${id}/admin`} replace />;
    return (
      <GroupShell theme={theme} name={name} nav={nav}>
        {group.role !== "admin" ? (
          <Alert className="d:max-w-[62ch]">
            <h1 className="text-xl max-w-none">This part is for the group's admins</h1>
            <p className="muted">Admins run the draw and change the settings. Ask one of them if something needs changing.</p>
            <BackButton to={`/g/${id}`} variant="default">Back to my card</BackButton>
          </Alert>
        ) : (
          <div className="adminv">
            <TabBar current={section} label="Admin sections" className="adminnav">
              {(Object.keys(SECTIONS) as AdminSection[]).map((k) => {
                const [label, Icon] = SECTIONS[k];
                return <Link key={k} to={`/g/${id}/admin/${k}`} aria-current={k === section ? "page" : undefined}><Icon aria-hidden="true" size={22} />{label}</Link>;
              })}
            </TabBar>
            <div className="min-w-0">
              {section === "overview" ? <Overview key={id} {...props} />
                : section === "members" ? <Members key={id} {...props} />
                : section === "settings" ? <Settings key={id} {...props} />
                : section === "moderation" ? <Moderation key={id} {...props} />
                : <Admins key={id} {...props} />}
            </div>
          </div>
        )}
      </GroupShell>
    );
  }

  if (!tabsFor(group).includes(current)) return <Navigate to={`/g/${id}`} replace />;

  return (
    <GroupShell theme={theme} name={name} nav={nav}>
      {current === "card" ? <MyCard key={id} {...props} />
        : current === "shared" ? <Shared key={id} {...props} />
        : current === "giftee" ? <Giftee key={id} {...props} />
        : <Thread key={id} group={group} />}
    </GroupShell>
  );
}
