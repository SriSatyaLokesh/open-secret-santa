import { Pencil, X } from "lucide-react";
import { useEffect, useState, type Dispatch, type FormEvent, type ReactNode, type SetStateAction } from "react";
import { flushSync } from "react-dom";
import { useNavigate } from "react-router-dom";
import { api, ApiError, capMessage, COUNTRY, type Country, fmtDate, loadTrouble, inr, range, said, type Me, type Poll } from "../api";
import { GiftTag } from "../components/GiftTag";
import { todayIn } from "../lib/dates";
import { linkHost, openCardsNoticeKey, SELECT } from "../lib/utils";
import type { TabProps } from "./Group";
import { Alert } from "@/components/ui/alert";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";

type Item = { id: string; title: string; link: string | null; price: number | null; notes: string };
type Card = { about: string; allergies: string; pleaseNo: string; address: string; phone: string };
type MyData = { country: Country | null; projects: string[]; team: string | null; teams: string[]; card: Card; wishlist: Item[]; neverPair: string[]; sitOut: boolean; gameOptOut: boolean; leaderboardOptIn: boolean; keepSecret: boolean; cardShare: Share };
type Share = "santa" | "projects" | "group";
type Named = { id: string; name: string };
type MyGift = { state: "not_sent" | "sent" | "received" | "confirmed"; hintOnSend: string | null; receivedAt: string | null; overdue: boolean; canRequestBackup: boolean };
type Member = Named & { role: "admin" | "member" };
type Loaded = { me: Me; mine: MyData; projects: Named[]; members: Member[]; gift: MyGift | null };

const LOCK_WHY = "The draw has run, so this is fixed. Changing it now could break the pairs.";
const validPhone = (v: string) => {
  const t = v.trim();
  if (t.length > 30 || !/^[+\d\s().-]+$/.test(t)) return false;
  const digits = t.replace(/\D/g, "").length;
  return digits >= 7 && digits <= 20;
};
const SEES = { group: "Everyone in the group sees this", me: "Only you see this" };
/** Who sees the wishlist, about me and address follows the share setting. */
const SANTA_SEES: Record<Share, [string, string]> = {
  santa: ["Your Santa sees this", "Your Santa"],
  projects: ["Your Santa and your project mates see this", "Santa and project mates"],
  group: ["Your Santa and everyone in the group see this", "Santa and group"],
};
type Who = "santa" | "group" | "me";

const Lock = () => <p className="lock" role="note">{LOCK_WHY}</p>;

export function MyCard({ group, reload }: TabProps) {
  const gid = group.id;
  const locked = group.drawState !== "open";
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState<unknown>(false);
  const load = () => {
    setFailed(false);
    Promise.all([
      api<Me>("GET", "/api/me"),
      api<MyData>("GET", `/api/groups/${gid}/me`),
      api<Named[]>("GET", `/api/groups/${gid}/projects`),
      api<Member[]>("GET", `/api/groups/${gid}/members`),
      // Only people in the draw have a gift to receive; 404 means "sat out".
      locked ? api<MyGift>("GET", `/api/groups/${gid}/my-gift`).catch((e) => (e instanceof ApiError && e.status === 404 ? null : Promise.reject(e))) : null,
    ]).then(([me, mine, projects, members, gift]) => setData({ me, mine, projects, members, gift }), (e) => setFailed(e));
  };
  useEffect(load, [gid, locked]);

  if (failed)
    return (
      <Alert variant="error" role="alert" className="d:max-w-[62ch]">
        <h1 className="text-xl max-w-none">We couldn't load your card</h1>
        <p className="muted">{loadTrouble(failed)}</p>
        <Button type="button" onClick={load}>Try again</Button>
      </Alert>
    );
  if (!data)
    return (
      <div className="grid gap-4" aria-busy="true" role="status">
        <span className="sr-only">Loading your card…</span>
        <Skeleton className="h-8 w-1/2" />
        {[0, 1, 2].map((i) => <Skeleton key={i} className="h-16 rounded-card" />)}
      </div>
    );
  return <CardForm {...data} group={group} locked={locked} reloadGift={load} reloadGroup={reload} />;
}

function CardForm({ me, mine, projects: allProjects, members, gift, group, locked, reloadGift, reloadGroup }:
  Loaded & Pick<TabProps, "group"> & { locked: boolean; reloadGift: () => void; reloadGroup: () => void }) {
  const gid = group.id;
  const [card, setCard] = useState(mine.card);
  const [projects, setProjects] = useState(mine.projects);
  const [projectList, setProjectList] = useState(allProjects);
  const [team, setTeam] = useState(mine.team);
  const [teamList, setTeamList] = useState(mine.teams);
  const [never, setNever] = useState(mine.neverPair);
  const [flags, setFlags] = useState({ sitOut: mine.sitOut, gameOptOut: mine.gameOptOut, leaderboardOptIn: mine.leaderboardOptIn, keepSecret: mine.keepSecret });
  const [share, setShare] = useState(mine.cardShare);
  const sharedWith: Share = group.openCards ? "group" : share; // an admin's switch wins; the member's own choice is kept
  const [satOut, setSatOut] = useState(mine.sitOut); // as saved, for the note under the heading
  const remote = group.groupType === "remote";
  const [saved, setSaved] = useState({ country: mine.country, address: !!mine.card.address.trim(), phone: !!mine.card.phone.trim() }); // as saved, for the notice and the lock
  const [picked, setPicked] = useState<Country | "">(mine.country ?? "");
  const [tried, setTried] = useState(false); // a save was stopped by a missing or invalid detail
  const fixed = locked ? saved.country : null; // from the draw on, a saved country can't change
  const country = fixed ?? picked;
  const out = locked ? satOut : flags.sitOut;
  const required = !out && group.drawState !== "revealed";
  const noCountry = required && !country;
  const noAddress = required && remote && !card.address.trim();
  const trimmedPhone = card.phone.trim();
  const missingPhone = required && remote && !trimmedPhone;
  const invalidPhone = !!trimmedPhone && !validPhone(trimmedPhone);
  const badPhone = missingPhone || invalidPhone;
  const [wish, setWish] = useState(mine.wishlist);
  const [open, setOpen] = useState("projects");
  const [status, setStatus] = useState<"" | "dirty" | "saving" | "saved" | "error">("");
  const [saveError, setSaveError] = useState("");
  const noticeKey = openCardsNoticeKey(group);
  const readDismissed = (key: string | null) => {
    if (!key) return false;
    try {
      return localStorage.getItem(key) === "1";
    } catch {
      return false;
    }
  };
  const [dismissed, setDismissed] = useState(() => readDismissed(noticeKey));
  useEffect(() => {
    setDismissed(readDismissed(noticeKey));
  }, [noticeKey]);
  const dismissNotice = () => {
    if (!noticeKey) return;
    try {
      localStorage.setItem(noticeKey, "1");
    } catch {
      // Ignore storage failures (e.g. private browsing); still hide in memory.
    }
    setDismissed(true);
    document.getElementById("main")?.focus();
  };

  const missingParts = [!saved.country && "country", remote && !saved.address && "address", remote && !saved.phone && "phone number"].filter(Boolean) as string[];
  const missing = missingParts.length > 1 ? `${missingParts.slice(0, -1).join(", ")} and ${missingParts[missingParts.length - 1]}` : missingParts[0] ?? "";
  const missingPron = missingParts.length > 1 ? "them" : "it";

  const dirty = <T,>(set: (v: T) => void) => (v: T) => { set(v); setStatus("dirty"); };
  const field = (k: keyof Card) => ({
    id: k, value: card[k], maxLength: 1000,
    onChange: (e: { currentTarget: { value: string } }) => dirty(setCard)({ ...card, [k]: e.currentTarget.value }),
  });

  const save = async () => {
    if (noCountry || noAddress || badPhone) {
      setTried(true);
      goTo("address", noCountry ? "#country" : noAddress ? "#address" : "#phone");
      return;
    }
    setStatus("saving");
    try {
      await api("PUT", `/api/groups/${gid}/me`, {
        card, ...(country && { country }), cardShare: share, gameOptOut: flags.gameOptOut, leaderboardOptIn: flags.leaderboardOptIn,
        // Only when changed: after the reveal it is refused.
        ...(flags.keepSecret !== mine.keepSecret && group.drawState !== "revealed" && { keepSecret: flags.keepSecret }),
        // Locked after the draw; sending them would be refused.
        ...(!locked && { projects, team, neverPair: never, sitOut: flags.sitOut }),
      });
      if (!locked) setSatOut(flags.sitOut);
      setSaved({ country: country || null, address: !!card.address.trim(), phone: !!trimmedPhone });
      setTried(false);
      setStatus("saved");
    } catch (e) {
      if (e instanceof ApiError && e.code === "group_locked") {
        setSaveError("The draw has run, so projects, team, never-pair, sitting out and your country are now locked. Your other changes are still here, so save again to keep them.");
        reloadGroup();
      } else setSaveError(e instanceof ApiError && e.code === "invalid_input" ? `Check your card: ${e.message}.` : e instanceof ApiError && e.code !== "network" ? "Something went wrong on our side. Nothing you typed is lost. Try again." : "We couldn't reach the server. Nothing you typed is lost.");
      setStatus("error");
    }
  };

  const parts: [string, string, Who, ReactNode, boolean][] = [
    ["projects", "Projects", "group", <Projects key="p" gid={gid} locked={locked} list={projectList} setList={setProjectList} picked={projects} setPicked={dirty(setProjects)} />, projects.length > 0],
    ["team", "Team", "group", <Team key="t" locked={locked} list={teamList} setList={setTeamList} picked={team} setPicked={dirty(setTeam)} />, !!team],
    ["wish", "Wishlist", "santa", <Wishlist key="w" gid={gid} wish={wish} setWish={setWish} budget={`${inr(group.budgetMin)} to ${inr(group.budgetMax)}`} />, wish.length > 0],
    ["about", "About me, allergies, please no", "santa", (
      <div key="a" className="grid gap-4">
        <div className="grid gap-1 min-w-0"><Label htmlFor="about">About me (optional)</Label><Textarea {...field("about")} placeholder="Sizes, favourite things, what makes you smile" /></div>
        <div className="grid gap-1 min-w-0"><Label htmlFor="allergies">Allergies (optional)</Label><Input {...field("allergies")} placeholder="Anything your Santa must avoid" aria-describedby="al-help" />
          <p id="al-help" className="text-sm text-muted">Only what a gift-giver needs to know.</p></div>
        <div className="grid gap-1 min-w-0"><Label htmlFor="pleaseNo">Please no (optional)</Label><Input {...field("pleaseNo")} placeholder="Things you would rather not get" aria-describedby="pn-help" />
          <p id="pn-help" className="text-sm text-muted">Shown to your Santa in red before they buy.</p></div>
      </div>
    ), !!(card.about || card.allergies || card.pleaseNo)],
    ["address", "Country, address and phone", "santa", (
      <div key="ad" className="grid gap-4">
        {out && group.drawState !== "revealed" && <p className="small">You can leave these empty while you sit out.{remote && " If others can see your card, an empty address or phone number can show that you're sitting out."}</p>}
        <div className="grid gap-1 min-w-0">
          {fixed ? <><p className="text-sm text-ink-2">Country</p><p className="font-semibold mb-1">{COUNTRY[fixed]}</p><Lock /></> : (
            <>
              <Label htmlFor="country">Country ({required ? "required" : "optional"})</Label>
              <select id="country" className={`${SELECT} aria-[invalid=true]:border-error`} value={picked} required={required} autoComplete="country" aria-invalid={tried && noCountry} aria-describedby={tried && noCountry ? "co-err co-help" : "co-help"}
                onChange={(e) => dirty(setPicked)(e.target.value as Country)}>
                <option value="" disabled>Choose a country</option>
                {Object.entries(COUNTRY).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              {tried && noCountry && <p id="co-err" className="err-text">Choose your country.</p>}
              <p id="co-help" className="text-sm text-muted">{locked ? "Names are drawn, so you can't change this once it's saved." : "People are only matched within the same country. It's fixed once names are drawn."}</p>
            </>
          )}
        </div>
      <div className="grid gap-1 min-w-0"><Label htmlFor="address">Address ({required && remote ? "required" : "optional"})</Label>
        <Textarea {...field("address")} className="aria-[invalid=true]:border-error" placeholder={remote ? "Where your Santa should ship your gift" : "Add it only if gifts will be posted"} autoComplete="street-address" required={required && remote} aria-invalid={tried && noAddress} aria-describedby={tried && noAddress ? "ad-err ad-help" : "ad-help"} />
        {tried && noAddress && <p id="ad-err" className="err-text">Add your address.</p>}
        <p id="ad-help" className="text-sm text-muted">It is deleted 30 days after the reveal.{!group.openCards && " An admin can open all cards to the group, addresses included."}</p></div>
      <div className="grid gap-1 min-w-0"><Label htmlFor="phone">Phone number ({required && remote ? "required" : "optional"})</Label>
        <Input id="phone" type="tel" autoComplete="tel" maxLength={30} value={card.phone} className="aria-[invalid=true]:border-error" placeholder={remote ? "For courier or delivery updates" : "Optional contact number"} required={required && remote} aria-invalid={tried && badPhone} aria-describedby={tried && badPhone ? "ph-err ph-help" : "ph-help"} onChange={(e) => dirty(setCard)({ ...card, phone: e.currentTarget.value })} />
        {tried && badPhone && <p id="ph-err" className="err-text">{missingPhone ? "Add your phone number." : "Enter a valid phone number (7 to 20 digits)."}</p>}
        <p id="ph-help" className="text-sm text-muted">It is deleted 30 days after the reveal.{!group.openCards && " An admin can open all cards to the group, phone numbers included."}</p>
        {group.openCards ? <p className="lock mt-3" role="note">An admin opened all cards to the group, so everyone in it can see your card and wishlist.</p> : <fieldset className="grid min-w-0 mt-3" aria-describedby="cs-help">
          <legend className="font-semibold mb-1">Who can see your card and wishlist</legend>
          {([["santa", "Only my Santa"], ["projects", "My project mates"], ["group", "Everyone in the group"]] as const).map(([v, t]) => (
            <label key={v} className="flex items-center gap-3 min-h-11 cursor-pointer">
              <input type="radio" name="cardShare" className="size-5 accent-accent-2" checked={share === v} onChange={() => dirty(setShare)(v)} />{t}
            </label>
          ))}
          <p id="cs-help" className="text-sm text-muted">Your Santa always can. Project mates are members who picked one of your projects. An admin can open all cards to the group, whatever you pick here.</p>
        </fieldset>}</div></div>
    ), out || (!!country && (!remote || (!!card.address.trim() && validPhone(card.phone))))],
  ];
  const neverPart: [string, string, Who, ReactNode, null] = ["never", "Never pair with", "me",
    <NeverPair key="n" others={members.filter((m) => m.id !== me.id)} picked={never} setPicked={dirty(setNever)} locked={locked} />, null];
  const done = parts.filter((p) => p[4]).length;
  const flag = (k: keyof typeof flags) => ({ checked: flags[k], onChange: (e: { currentTarget: { checked: boolean } }) => dirty(setFlags)({ ...flags, [k]: e.currentTarget.checked }) });
  const choices = (
    <div>
      {/* After the draw sitting out can't change; the note under the heading says if you did. */}
      {!locked && (
        <label className="sw"><span className="sw__t">Sit this one out<small>You stay in the group but are left out of the draw.{group.revealMode === "party" && " After the reveal, the list of pairs shows who took part."}</small></span>
          <input type="checkbox" role="switch" {...flag("sitOut")} /></label>
      )}
      {group.gameOn && (
        <label className="sw"><span className="sw__t">Skip the guessing game<small>No hints or guesses for you. You still get a gift.</small></span>
          <input type="checkbox" role="switch" {...flag("gameOptOut")} /></label>
      )}
      {group.revealMode !== "none" && (
        <label className="sw"><span className="sw__t">Keep me secret at the reveal<small>Your giftee won't see your name. Want to stay fully secret? Turn off Hint &amp; Guess for yourself too.</small></span>
          <input type="checkbox" role="switch" disabled={group.drawState === "revealed"} {...flag("keepSecret")} /></label>
      )}
      <label className="sw"><span className="sw__t">Show me on the leaderboard<small>After the reveal, with your name. Leave off to stay off the board.{group.guessed ? " In this group everyone's result is also shown at the reveal."
        : group.drawState === "open" && group.revealMode === "party" && group.gameOn && group.showGuesses && " If 6 or more people are in the draw, everyone's result is also shown at the reveal."}</small></span>
        <input type="checkbox" role="switch" {...flag("leaderboardOptIn")} /></label>
    </div>
  );
  // No "who sees this" on the choices: the leaderboard publishes your name.
  const all: [string, string, Who | null, ReactNode, boolean | null][] = [...parts, neverPart, ["choices", locked ? "Game and leaderboard" : "Draw, game and leaderboard", null, choices, null]];
  const short = { santa: SANTA_SEES[sharedWith][1], group: "Group", me: "Only you" };
  const sees = (w: Who) => (w === "santa" ? SANTA_SEES[sharedWith][0] : SEES[w]);
  const side = (k: string, who: Who | null) => (locked && (k === "projects" || k === "team" || k === "never") ? "Locked" : who ? short[who] : "");
  const railName = (k: string, t: string) => (k === "about" ? "About me" : t);
  const goTo = (k: string, focus = `#sec-${k} > summary`) => { setOpen(k); document.getElementById(`sec-${k}`)?.scrollIntoView({ block: "start" });
    requestAnimationFrame(() => document.querySelector<HTMLElement>(focus)?.focus());
  };

  return (
    <div className="cgrid">
      <nav className="card rail" aria-label="Card checklist">
        <h2 className="text-md">{done} of {parts.length} filled in</h2>
        <ul>
          {all.map(([k, t, who, , ok]) => (
            <li key={k}><button type="button" onClick={() => goTo(k)} aria-current={open === k ? "true" : undefined}>
              <Tick on={ok} /><span>{railName(k, t)}{k === "address" && required && <small>Required</small>}{side(k, who) && <small>{side(k, who)}</small>}{ok !== null && <span className="sr-only">{ok ? ", filled in" : ", not filled in"}</span>}</span>
            </button></li>
          ))}
        </ul>
      </nav>
      <div className="head grid gap-2">
        <h1>My card</h1>
        {satOut && <p className="lock" role="note">{locked ? "You sat this one out, so you're not in the draw." : "You're sitting this one out. You won't be in the draw."}</p>}
        <p className="muted">{done} of {parts.length} parts filled in. {!required ? "All are optional." : remote ? "Country, address and phone are required. Everything else is optional." : "Your country is required. Everything else is optional."}</p>
        <div className="meter" role="progressbar" aria-valuemin={0} aria-valuemax={parts.length} aria-valuenow={done} aria-label="Card progress">
          <i style={{ transform: `scaleX(${done / parts.length})` }} />
        </div>
      </div>
      <div className="tagcol"><Preview card={card} wish={wish} team={team} /></div>
      <div className="mainc grid gap-4">
        {!dismissed && group.openCards && (
          <Alert role="region" aria-labelledby="open-h">
            <div className="flex items-start justify-between gap-3">
              <h2 id="open-h" className="text-md min-w-0">Everyone in the group can see your card</h2>
              <Button type="button" variant="ghost" size="sm" className="size-11 min-h-11 shrink-0 p-0 -mt-1 -mr-1" aria-label="Dismiss notice" onClick={dismissNotice}>
                <X size={20} aria-hidden="true" />
              </Button>
            </div>
            <p className="muted">An admin opened all cards. That includes your wishlist, about me, allergies, country, address and phone number, whatever you chose before. You can clear anything optional, then save. Your Santa won't see it either.{required && remote && (locked ? " Your address and phone number have to stay until the reveal, so your gift can reach you." : " To clear your address or phone number, sit this one out first.")}</p>
          </Alert>
        )}
        {!dismissed && !group.openCards && group.cardsOpenedAt && (
          <Alert role="note">
            <div className="flex items-start justify-between gap-3">
              <p className="min-w-0">An admin opened all cards to the group on {fmtDate(todayIn(group.timezone, new Date(group.cardsOpenedAt)))}. They're closed again now.</p>
              <Button type="button" variant="ghost" size="sm" className="size-11 min-h-11 shrink-0 p-0 -mt-1 -mr-1" aria-label="Dismiss notice" onClick={dismissNotice}>
                <X size={20} aria-hidden="true" />
              </Button>
            </div>
          </Alert>
        )}
        {!locked && <BudgetPoll gid={gid} reloadGroup={reloadGroup} />}
        {status === "error" && (
          <div className="alert" role="alert"><p><strong>Your card did not save.</strong> {saveError}</p>
            <Button type="button" variant="secondary" size="sm" onClick={save}>Try saving again</Button></div>
        )}
        {required && missing && (
          <Alert role="region" aria-labelledby="addr-h">
            <h2 id="addr-h" className="text-md">Add your {missing}</h2>
            <p className="muted">{remote ? `Your gift can't reach you without ${missingPron}.` : locked ? "" : "Names can only be drawn once everyone has chosen one."} {group.openCards ? `Everyone in the group will see ${missingPron}, because an admin opened all cards.` : `Only your Santa sees ${missingPron}, unless you share your card or an admin opens all cards to the group.`}</p>
            <Button type="button" variant="secondary" size="sm" onClick={() => goTo("address", noCountry ? "#country" : noAddress ? "#address" : "#phone")}>Add my {missing}</Button>
          </Alert>
        )}
        {gift && <Received gid={gid} gift={gift} remote={remote} wrapped={remote && group.drawState !== "revealed" && todayIn(group.timezone) < group.exchangeDate ? `Keep it wrapped until ${fmtDate(group.exchangeDate)}.` : ""} reload={reloadGift} />}
        <div className="grid gap-3">
          {all.map(([k, t, who, body, ok]) => (
            <details key={k} id={`sec-${k}`} className="acc" open={open === k}
              onToggle={(e) => { const o = e.currentTarget.open; setOpen((cur) => (o ? k : cur === k ? "" : cur)); }}>
              <summary><Tick on={ok} /><h2>{t}{k === "address" && required && <span className="small block">Required</span>}</h2>{ok !== null && <span className="sr-only">{ok ? "Filled in" : "Not filled in"}</span>}{side(k, who) && <small>{side(k, who)}</small>}</summary>
              <div className="acc__body">{who && <p className={`priv ${who === "me" ? "priv--me" : ""}`}>{sees(who)}</p>}{body}</div>
            </details>
          ))}
        </div>
        <div className="savebar">
          <span aria-live="polite">{tried && (noCountry || noAddress || missingPhone) ? "Not saved. A required detail is missing." : tried && invalidPhone ? "Not saved. Check your phone number." : status === "saved" ? "Saved just now" : status === "saving" ? "Saving…" : "Changes save when you press the button"}</span>
          <Button type="button" size="sm" className="flex-none whitespace-nowrap" onClick={save} disabled={status === "saving"}>Save my card</Button>
        </div>
        <Leave group={group} members={members} satOut={satOut} />
      </div>
    </div>
  );
}

/** Leaving: confirm first; the only admin of a group with others in it must hand over first (the server refuses too). */
function Leave({ group, members, satOut }: Pick<TabProps, "group"> & { members: Member[]; satOut: boolean }) {
  const navigate = useNavigate();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const lastAdmin = group.role === "admin" && members.length > 1 && members.filter((m) => m.role === "admin").length === 1;
  // Only someone in a live draw has a Santa to re-match.
  const inDraw = (group.drawState === "drawn" || group.drawState === "locked") && !satOut;
  const leave = async () => {
    setBusy(true);
    setError("");
    try {
      await api("DELETE", `/api/groups/${group.id}/members/me`);
      navigate("/groups");
    } catch (e) {
      setError(e instanceof ApiError && (e.code === "last_admin" || e.code === "conflict") ? e.message : "That didn't go through. You're still in the group. Try again.");
      setBusy(false);
    }
  };
  return (
    <section className="grid gap-2 justify-items-start border-t border-rule pt-4" aria-labelledby="leave-h">
      <h2 id="leave-h" className="text-md">Leave this group</h2>
      <AlertDialog onOpenChange={(o) => !o && setError("")}>
        <AlertDialogTrigger asChild>
          <Button variant="ghost" className="text-error" type="button" disabled={lastAdmin} aria-describedby={lastAdmin ? "leave-why" : undefined}>Leave group</Button>
        </AlertDialogTrigger>
        <AlertDialogContent onEscapeKeyDown={(e) => busy && e.preventDefault()}>
          <AlertDialogTitle>Leave {group.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            {members.length === 1
              ? `You're the only member, so ${group.name} will be deleted.`
              : inDraw
              ? `You'll leave ${group.name}. Your card and wishlist are deleted, and whoever was giving to you will be given someone else.`
              : `You'll leave ${group.name}. Your card and wishlist are deleted.`}
          </AlertDialogDescription>
          {error && <p className="err-text" role="alert">{error}</p>}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Stay</AlertDialogCancel>
            {/* plain Button, not AlertDialog.Action (which closes): the dialog must stay open to show an error */}
            <Button type="button" onClick={leave} disabled={busy}>{busy ? "Leaving…" : "Leave group"}</Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {lastAdmin && <p id="leave-why" className="small">Make someone else an admin first.</p>}
    </section>
  );
}

/** null: a part with nothing to fill in; an invisible tick keeps its title in line with the rest. */
/** Progress tick; null marks a setting, not a part of the card, with a sliders icon instead. */
const Tick = ({ on }: { on: boolean | null }) => on === null ? (
  <span className="tick tick--set" aria-hidden="true">
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M4 7h10M18 7h2M4 17h4M12 17h8" /><circle cx="16" cy="7" r="2" /><circle cx="10" cy="17" r="2" /></svg>
  </span>
) : (
  <span className={`tick ${on ? "tick--on" : ""}`} aria-hidden="true">{on && "✓"}</span>
);

/** Picked people as removable chips, and a select to add more: scales to a 100-person group, unlike one chip per member. */
function NeverPair({ others, picked, setPicked, locked }: { others: Member[]; picked: string[]; setPicked: (p: string[]) => void; locked: boolean }) {
  const name = new Map(others.map((m) => [m.id, m.name]));
  const shown = picked.filter((id) => name.has(id)); // someone who left drops out of the list
  const rest = others.filter((m) => !picked.includes(m.id));
  return (
    <div className="grid gap-3">
      {shown.length > 0 ? (
        <ul className="picked" aria-label="Never paired with">
          {shown.map((id) => (
            <li key={id}>{name.get(id)}
              {!locked && <button type="button" aria-label={`Remove ${name.get(id)}`} onClick={() => setPicked(picked.filter((p) => p !== id))}>×</button>}
            </li>
          ))}
        </ul>
      ) : <p className="small text-muted">{locked ? "You didn't pick anyone." : "Nobody yet."}</p>}
      {locked ? <Lock /> : (
        <>
          {rest.length > 0 && (
            <div className="grid gap-1 min-w-0">
              <Label htmlFor="never-add">Add someone</Label>
              <select id="never-add" className={SELECT} value="" onChange={(e) => e.target.value && setPicked([...picked, e.target.value])}>
                <option value="">Choose a member</option>
                {rest.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
              </select>
            </div>
          )}
          <p className="small">The draw will never match you with anyone here, in either direction. They are never told.</p>
        </>
      )}
    </div>
  );
}

/** The still tag my Santa reads. Never the address. */
function Preview({ card, wish, team }: { card: Card; wish: Item[]; team: string | null }) {
  const none = (t: string) => <span className="muted">{t}</span>;
  return (
    <GiftTag variant="still" className="santa" aria-label="Preview of what your Santa sees">
      <h2>What my Santa sees</h2>
      <dl>
        <div><dt>Team</dt><dd className="[overflow-wrap:anywhere]">{team || none("None picked")}</dd></div>
        <div><dt>Wishlist</dt><dd>{wish.length ? <ul>{wish.map((w) => <li key={w.id}>{w.title}{w.price ? `, ${inr(w.price)}` : ""}</li>)}</ul> : none("Nothing yet")}</dd></div>
        <div><dt>About me</dt><dd>{card.about || none("Nothing yet")}</dd></div>
        <div><dt>Allergies</dt><dd>{card.allergies || none("None given")}</dd></div>
        <div><dt>Please no</dt><dd className="text-error">{card.pleaseNo || none("Nothing")}</dd></div>
      </dl>
      <p className="small">Updates as you type. Your name is never on it.</p>
    </GiftTag>
  );
}

function Projects({ gid, locked, list, setList, picked, setPicked }:
  { gid: string; locked: boolean; list: Named[]; setList: (l: Named[]) => void; picked: string[]; setPicked: (p: string[]) => void }) {
  const [error, setError] = useState("");
  const add = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget;
    const name = String(new FormData(f).get("name")).trim();
    if (!name) return;
    try {
      const p = await api<Named>("POST", `/api/groups/${gid}/projects`, { name });
      if (!list.some((x) => x.id === p.id)) setList([...list, p]);
      if (!picked.includes(p.id)) setPicked([...picked, p.id]);
      f.reset();
      setError("");
    } catch (e) {
      setError(capMessage(e) ?? "We couldn't add that project. Try again.");
    }
  };
  return (
    <div className="grid gap-3">
      {list.length ? (
        <ToggleGroup type="multiple" variant="chip" aria-label="My projects" value={picked} onValueChange={setPicked} disabled={locked}>
          {list.map((p) => <ToggleGroupItem key={p.id} value={p.id}>{p.name}</ToggleGroupItem>)}
        </ToggleGroup>
      ) : <p className="muted">No projects yet. Add the one you work on.</p>}
      {locked ? <Lock /> : (
        <form className="grid gap-2" onSubmit={add}>
          <div className="flex flex-wrap gap-3 items-end">
            <div className="grid gap-1 min-w-0 flex-1 basis-[14rem]"><Label htmlFor="np">Not listed? Add a project</Label><Input id="np" name="name" maxLength={60} placeholder="Project name" /></div>
            <Button variant="secondary" size="sm" type="submit">+ Add project</Button>
          </div>
          <p className="small">New projects are added to the list for everyone.</p>
          {error && <p className="err-text" role="alert">{error}</p>}
        </form>
      )}
    </div>
  );
}

function Team({ locked, list, setList, picked, setPicked }:
  { locked: boolean; list: string[]; setList: (l: string[]) => void; picked: string | null; setPicked: (t: string | null) => void }) {
  const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();
  const add = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget;
    const name = String(new FormData(f).get("name")).trim();
    if (!name) return;
    const listed = list.find((x) => same(x, name));
    if (!listed) setList([...list, name].sort((a, b) => a.localeCompare(b)));
    setPicked(listed ?? name);
    f.reset();
  };
  return (
    <div className="grid gap-3">
      <ToggleGroup type="single" variant="chip" aria-label="My team" value={list.find((x) => picked && same(x, picked)) ?? ""} onValueChange={(v) => setPicked(v || null)} disabled={locked}>
        {list.map((t) => <ToggleGroupItem key={t} value={t} className="py-2 [overflow-wrap:anywhere]">{t}</ToggleGroupItem>)}
      </ToggleGroup>
      {locked ? <Lock /> : (
        <form className="grid gap-2" onSubmit={add}>
          <div className="flex flex-wrap gap-3 items-end">
            <div className="grid gap-1 min-w-0 flex-1 basis-[14rem]"><Label htmlFor="nt">Not listed? Add your team</Label><Input id="nt" name="name" maxLength={60} placeholder="Team name" /></div>
            <Button variant="secondary" size="sm" type="submit">+ Add team</Button>
          </div>
          <p className="small">Others in the group see a new team once you save your card.</p>
        </form>
      )}
    </div>
  );
}

type WishFields = { title: string; link: string | null; price: number | null };

/** The fields of one gift idea, for adding a new one or editing `item`. `save` throws to keep what was typed. */
function WishForm({ item, save, onCancel }: { item?: Item; save: (f: WishFields) => Promise<void>; onCancel?: () => void }) {
  const [error, setError] = useState("");
  const id = (f: string) => (item ? `${f}-${item.id}` : f);
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget;
    const d = new FormData(f);
    const title = String(d.get("title")).trim(), link = String(d.get("link")).trim(), price = String(d.get("price")).trim();
    if (!title) return setError("Give the gift idea a name.");
    if (link && !(link.startsWith("https://") && linkHost(link))) return setError("Links need to be a full address that starts with https://");
    setError("");
    try {
      await save({ title, link: link || null, price: price ? Number(price) : null });
      f.reset();
    } catch (err) {
      setError(err instanceof ApiError && err.code === "invalid_input" ? `Check the idea: ${err.message}.` : capMessage(err) ?? `We couldn't ${item ? "save" : "add"} that. Try again.`);
    }
  };
  const err = error ? id("wish-err") : undefined;
  return (
    <form className="grid gap-3 grid-cols-[1fr_120px] w-full" onSubmit={submit} noValidate aria-label={item ? `Edit ${item.title}` : undefined}>
      <div className="grid gap-1 min-w-0 col-span-2"><Label htmlFor={id("nwt")}>Gift idea</Label><Input id={id("nwt")} name="title" maxLength={120} defaultValue={item?.title} autoFocus={!!item} placeholder="Anything you would like, plain words are fine" aria-invalid={error.startsWith("Give")} aria-describedby={err} /></div>
      <div className="grid gap-1 min-w-0"><Label htmlFor={id("nwl")}>Link, if you have one</Label><Input id={id("nwl")} name="link" type="url" maxLength={1000} defaultValue={item?.link ?? ""} placeholder="https://…" aria-invalid={error.startsWith("Links")} aria-describedby={err} /></div>
      <div className="grid gap-1 min-w-0"><Label htmlFor={id("nwp")}>Price in ₹</Label><Input id={id("nwp")} name="price" type="number" inputMode="numeric" min={0} max={10_000_000} step={1} defaultValue={item?.price ?? ""} placeholder="Rough" /></div>
      {error && <p id={err} className="err-text col-span-2" role="alert">{error}</p>}
      {item ? (
        <div className="col-span-2 flex flex-wrap gap-2">
          <Button size="sm" type="submit">Save</Button>
          <Button variant="secondary" size="sm" type="button" onClick={onCancel}>Cancel</Button>
        </div>
      ) : <Button variant="secondary" size="sm" className="col-span-2" type="submit">Add to my list</Button>}
    </form>
  );
}

function WishRow({ item, save, remove }: { item: Item; save: (f: WishFields) => Promise<void>; remove: () => void }) {
  const [editing, setEditing] = useState(false);
  const close = () => { flushSync(() => setEditing(false)); document.getElementById(`edit-${item.id}`)?.focus(); };
  if (editing) return <li className="py-4!"><WishForm item={item} save={async (f) => { await save(f); close(); }} onCancel={close} /></li>;
  return (
    <li>
      <div className="wish__t">{item.title}{item.link && <small><a href={item.link} target="_blank" rel="noopener noreferrer">Link</a></small>}</div>
      <span className="tabular-nums whitespace-nowrap">{item.price != null ? inr(item.price) : ""}</span>
      <div className="flex flex-none">
        <button type="button" className="x grid place-items-center" id={`edit-${item.id}`} onClick={() => setEditing(true)} aria-label={`Edit ${item.title}`}><Pencil size={18} aria-hidden="true" /></button>
        <button type="button" className="x" onClick={remove} aria-label={`Remove ${item.title}`}>✕</button>
      </div>
    </li>
  );
}

function Wishlist({ gid, wish, setWish, budget }: { gid: string; wish: Item[]; setWish: Dispatch<SetStateAction<Item[]>>; budget: string }) {
  const [error, setError] = useState("");
  const url = `/api/groups/${gid}/wishlist`;
  const add = async (f: WishFields) => {
    const item = await api<Item>("POST", url, f);
    setWish((l) => [...l, item]);
  };
  const edit = async (id: string, f: WishFields) => {
    const item = await api<Item>("PATCH", `${url}/${id}`, f);
    setWish((l) => l.map((w) => (w.id === id ? item : w)));
  };
  const remove = (id: string) => {
    setError("");
    api("DELETE", `${url}/${id}`).then(() => { setWish((l) => l.filter((w) => w.id !== id)); document.getElementById("nwt")?.focus(); }, () => setError("We couldn't remove that. Try again."));
  };
  return (
    <div className="grid gap-3">
      {wish.length ? (
        <ul className="wish">{wish.map((w) => <WishRow key={w.id} item={w} save={(f) => edit(w.id, f)} remove={() => remove(w.id)} />)}</ul>
      ) : <p className="muted">Nothing here yet. Even one idea helps your Santa a lot.</p>}
      {error && <p className="err-text" role="alert">{error}</p>}
      <WishForm save={add} />
      <p className="small">Group budget is {budget}. Ideas save straight away.</p>
    </div>
  );
}

/** Anonymous budget vote. Totals show only once you've voted; nobody sees who picked what. */
function BudgetPoll({ gid, reloadGroup }: { gid: string; reloadGroup: () => void }) {
  const url = `/api/groups/${gid}/poll`;
  const [poll, setPoll] = useState<Poll | null>(null);
  const [pick, setPick] = useState<number | null>(null);
  const [changing, setChanging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState("");
  const [error, setError] = useState("");
  const load = () => api<Poll>("GET", url).then((p) => { setPoll(p); setPick(p.myVote); });
  // A poll is optional extra; if it can't load, the card page works without it.
  useEffect(() => { load().catch(() => {}); }, [url]);
  // A poll that closed under you keeps the card just long enough to say so.
  if (!poll?.options && !error) return null;
  const opts = poll?.options;
  const focusHead = () => requestAnimationFrame(() => document.getElementById("bp-h")?.focus());
  const vote = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setSaved("");
    setError("");
    try {
      await api("PUT", `${url}/vote`, { choice: pick });
      await load();
      setChanging(false);
      setSaved("Vote saved.");
    } catch (err) {
      setError(said(err));
      if (err instanceof ApiError && err.code === "group_locked") reloadGroup();
      if (err instanceof ApiError && err.code === "no_poll") load().catch(() => {}); // drops the dead form; the card keeps just the message
    }
    setBusy(false);
    focusHead(); // the form is replaced, or Vote was disabled while busy
  };
  const n = (i: number) => poll?.counts?.[i] ?? 0;
  return (
    <Card asChild className="grid gap-3"><section aria-labelledby="bp-h">
      <div className="grid gap-1">
        <h2 id="bp-h" tabIndex={-1}>Budget poll</h2>
        <p className="muted">Your organiser is asking what everyone would like to spend. Your vote is anonymous: nobody, the organiser included, sees who picked what.</p>
      </div>
      {!opts ? null : poll!.myVote != null && !changing ? (
        <>
          <ul className="rows">
            {opts.map((o, i) => (
              <li key={i} className="row">
                <span className="flex flex-wrap items-center gap-2"><span className="font-semibold tabular-nums">{range(o)}</span>{i === poll!.myVote && <Badge variant="mint">Your vote</Badge>}</span>
                <span className="small tabular-nums">{n(i)} {n(i) === 1 ? "vote" : "votes"}</span>
              </li>
            ))}
          </ul>
          <p className="small tabular-nums">{poll!.voted} voted so far. The organiser sets the budget.</p>
          <Button variant="secondary" size="sm" className="justify-self-start" type="button" onClick={() => { setSaved(""); setChanging(true); }}>Change vote</Button>
        </>
      ) : (
        <form className="grid gap-3" onSubmit={vote}>
          <fieldset className="grid min-w-0">
            <legend className="font-semibold mb-1">Which budget suits you?</legend>
            {opts.map((o, i) => (
              <label key={i} className="flex items-center gap-3 min-h-11 cursor-pointer tabular-nums">
                <input type="radio" name="bp-choice" className="size-5 accent-accent-2" required checked={pick === i} onChange={() => setPick(i)} autoFocus={changing && pick === i} />
                {range(o)}
              </label>
            ))}
          </fieldset>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={busy}>Vote</Button>
            {changing && <Button variant="secondary" type="button" onClick={() => { setChanging(false); setPick(poll!.myVote); setError(""); focusHead(); }}>Keep my vote</Button>}
          </div>
        </form>
      )}
      <p className="text-sm text-mint-deep" role="status">{saved}</p>
      {error && <p className="err-text" role="alert">{error}</p>}
    </section></Card>
  );
}

/** `wrapped`: the line that asks to keep a shipped gift closed, "" from exchange day on. */
function Received({ gid, gift, remote, wrapped, reload }: { gid: string; gift: MyGift; remote: boolean; wrapped: string; reload: () => void }) {
  const [asking, setAsking] = useState(false);
  const [returned, setReturned] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const post = async (path: string, body?: unknown) => {
    setBusy(true);
    try { await api("POST", `/api/groups/${gid}/${path}`, body); reload(); }
    catch (e) { setError(e instanceof ApiError && e.code === "invalid_input" ? "Notes are up to 280 characters, with no links." : "That didn't go through. Try again."); setBusy(false); }
  };
  if (gift.receivedAt)
    return (
      <Card asChild className="grid gap-2 bg-[color-mix(in_oklab,var(--color-mint)_30%,var(--color-card))]"><section aria-labelledby="got-h">
        <h2 id="got-h">You got your gift</h2>
        <p>{wrapped} Your Santa can see that it arrived. Who they are stays a secret until the reveal.</p>
      </section></Card>
    );
  const confirm = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const note = String(new FormData(e.currentTarget).get("note")).trim();
    post("received", note ? { note } : {});
  };
  const backupAsked = gift.overdue && !gift.canRequestBackup;
  return (
    <Card asChild className="grid gap-4"><section aria-labelledby="arr-h">
      <div className="grid gap-1">
        <h2 id="arr-h">Did your {remote ? "parcel" : "gift"} arrive?</h2>
        {wrapped && <p>{wrapped}</p>}
        <p className="muted">{gift.state === "sent" ? "Your Santa says it's on its way." : "You can tap this even if your Santa hasn't marked it as sent."}</p>
      </div>
      {gift.hintOnSend && <p className="hintnote">A hint from your Santa: {gift.hintOnSend}</p>}
      {asking ? (
        <form className="grid gap-3" onSubmit={confirm}>
          <div className="grid gap-1 min-w-0"><Label htmlFor="note">A thank-you for your Santa (optional)</Label>
            <Textarea id="note" name="note" maxLength={280} aria-describedby="note-help" autoFocus />
            <p id="note-help" className="text-sm text-muted">Your Santa sees this. Text only, no links.</p></div>
          <div className="flex flex-wrap gap-3">
            <Button variant="secondary" type="submit" disabled={busy}>Confirm, I got it</Button>
            <Button variant="secondary" size="sm" type="button" onClick={() => { setReturned(true); setAsking(false); }}>Not yet</Button>
          </div>
        </form>
      ) : <Button variant="secondary" className="justify-self-start" type="button" autoFocus={returned} onClick={() => setAsking(true)}>I got it</Button>}
      {gift.canRequestBackup && (
        <div className="grid gap-2 border-t border-rule pt-4">
          <p className="muted">{!remote ? "The swap is close and nothing has arrived." : wrapped ? "Gifts are opened soon and nothing has arrived." : "Nothing has arrived yet."} The organizer can arrange a backup gift without learning who your Santa is.</p>
          <Button variant="secondary" size="sm" className="justify-self-start" type="button" disabled={busy} onClick={() => post("backup-request")}>Request a backup gift</Button>
        </div>
      )}
      {backupAsked && <p className="small">You asked for a backup gift. The organizer can see it.</p>}
      {error && <p className="err-text" role="alert">{error}</p>}
    </section></Card>
  );
}
