import { useEffect, useState, type CSSProperties } from "react";
import { CircleAlert, Search, X } from "lucide-react";
import { api, ApiError, COUNTRY, inr, loadTrouble, type SharedCard, type SharedSummary } from "../api";
import type { TabProps } from "./Group";
import { GiftTag, tagClass } from "../components/GiftTag";
import { linkHost } from "../lib/utils";
import { Alert } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogClose, DialogContent, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Skeleton } from "@/components/ui/skeleton";

/** Cards other members chose to share with me. Read-only; blank fields are skipped. */
export function Shared({ group }: TabProps) {
  const [list, setList] = useState<SharedCard[] | null>(null);
  const [summary, setSummary] = useState<SharedSummary | null>(null);
  const [failed, setFailed] = useState<unknown>(false);
  const [query, setQuery] = useState("");
  const [selectedProjects, setSelectedProjects] = useState<string[]>([]);

  const load = () => {
    setFailed(false);
    Promise.all([
      api<SharedCard[]>("GET", `/api/groups/${group.id}/shared-cards`),
      api<SharedSummary>("GET", `/api/groups/${group.id}/shared-summary`),
    ]).then(
      ([cards, sum]) => {
        setList(cards);
        setSummary(sum);
      },
      setFailed,
    );
  };
  useEffect(() => {
    setQuery("");
    setSelectedProjects([]);
    load();
  }, [group.id]);

  const setItem = (personId: string, itemId: string, patch: { claimed: boolean; buyingByMe: boolean }) =>
    setList((cur) => cur && cur.map((p) => (p.id === personId ? { ...p, wishlist: p.wishlist.map((x) => (x.id === itemId ? { ...x, ...patch } : x)) } : p)));

  const onClaim = async (personId: string, w: SharedCard["wishlist"][number]) => {
    try {
      if (w.buyingByMe) await api("DELETE", `/api/groups/${group.id}/claims/${w.id}`);
      else await api("POST", `/api/groups/${group.id}/claims`, { itemId: w.id });
      setItem(personId, w.id, { claimed: !w.buyingByMe, buyingByMe: !w.buyingByMe });
    } catch (e) {
      if (e instanceof ApiError && e.code === "already_claimed") setItem(personId, w.id, { claimed: true, buyingByMe: false });
      throw e;
    }
  };

  if (failed)
    return (
      <Alert variant="error" role="alert" className="d:max-w-[62ch]">
        <h1 className="text-xl max-w-none">We couldn't load shared cards</h1>
        <p className="muted">{loadTrouble(failed)}</p>
        <Button type="button" onClick={load}>Try again</Button>
      </Alert>
    );
  if (!list || !summary)
    return (
      <div className="grid gap-4" aria-busy="true" role="status">
        <span className="sr-only">Loading shared cards…</span>
        <Skeleton className="h-8 w-1/2" />
        <div className="tags">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44 mt-7 rounded-card" />)}</div>
      </div>
    );

  const visibleIds = new Set(list.map((p) => p.id));
  const incompleteMembers = summary.incomplete.filter((m) => !visibleIds.has(m.id));
  const allProjects = Array.from(
    new Set([...list, ...incompleteMembers].flatMap((m) => m.projects)),
  ).sort((a, b) => a.localeCompare(b));

  const trimmedQuery = query.trim().toLowerCase();
  const hasActiveFilters = trimmedQuery.length > 0 || selectedProjects.length > 0;
  const matchesFilter = (m: { name: string; projects: string[] }) => {
    if (trimmedQuery && !m.name.toLowerCase().includes(trimmedQuery)) return false;
    if (selectedProjects.length > 0 && !m.projects.some((proj) => selectedProjects.includes(proj))) return false;
    return true;
  };
  const filteredCards = list.filter(matchesFilter);
  const filteredIncomplete = incompleteMembers.filter(matchesFilter);
  const totalVisible = list.length + incompleteMembers.length;
  const totalMatched = filteredCards.length + filteredIncomplete.length;
  const progressPct = summary.totalCount > 0 ? Math.min(100, Math.round((summary.filledCount / summary.totalCount) * 100)) : 0;

  const toggleProject = (proj: string) =>
    setSelectedProjects((cur) => (cur.includes(proj) ? cur.filter((p) => p !== proj) : [...cur, proj]));
  const clearFilters = () => {
    setQuery("");
    setSelectedProjects([]);
  };

  return (
    <div className="grid gap-4 min-w-0">
      <h1>{group.openCards ? "Everyone's cards" : "Shared with you"}</h1>
      {group.openCards && <p className="muted max-w-[62ch]">An admin opened all cards to the group. Keep addresses and phone numbers to yourself. People with nothing on their card aren't listed.</p>}

      {summary.totalCount > 0 && (
        <section
          aria-label="Group completion summary"
          className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-stock)] border border-rule bg-card px-4 py-3.5 shadow-[0_1px_2px_oklch(0%_0_0/0.04)]"
        >
          <div className="grid gap-1.5 flex-1 min-w-[220px]">
            <div className="flex flex-wrap items-baseline gap-2 text-[0.95rem]">
              <strong className="text-lg">{summary.filledCount} of {summary.totalCount} filled</strong>
              <span className="small">members have added card or wishlist details</span>
            </div>
            <div className="h-2 w-full max-w-[320px] rounded-full bg-paper-2 border border-rule overflow-hidden" aria-hidden="true">
              <div
                className="h-full rounded-full bg-[var(--color-mint-deep)] transition-[width] duration-200"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>
          {summary.incomplete.length > 0 && (
            <span className="inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-semibold bg-[color-mix(in_oklab,var(--color-error)_12%,var(--color-card))] text-error border border-[color-mix(in_oklab,var(--color-error)_35%,transparent)]">
              <CircleAlert size={14} aria-hidden="true" />
              {summary.incomplete.length} still missing details
            </span>
          )}
        </section>
      )}

      {totalVisible === 0 ? group.openCards ? <p>Nobody else has filled in their card yet.</p> : (
        <div className="grid gap-1">
          <p>Nobody has shared their card with you yet.</p>
          <p className="muted">You choose who sees your own card under "Who can see your card and wishlist" on My card.</p>
        </div>
      ) : (
        <>
          <section aria-label="Filter people" className="grid gap-3 rounded-[var(--radius-stock)] border border-rule bg-paper-2 p-3.5 sm:px-4">
            <div className="flex flex-wrap items-center gap-3">
              <div className="relative flex-1 min-w-[220px]">
                <Search size={18} aria-hidden="true" className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by name"
                  aria-label="Search by name"
                  className="w-full min-h-11 rounded-[var(--radius-input)] border border-rule bg-card pl-10 pr-11 py-2 text-base text-ink placeholder:text-muted"
                />
                {query && (
                  <button
                    type="button"
                    onClick={() => setQuery("")}
                    aria-label="Clear search"
                    className="absolute right-0 top-1/2 -translate-y-1/2 grid size-11 min-h-11 min-w-11 place-items-center rounded-full text-muted hover:text-ink cursor-pointer"
                  >
                    <X size={18} aria-hidden="true" />
                  </button>
                )}
              </div>
              {hasActiveFilters && (
                <span className="small tabular-nums" role="status">
                  Showing {totalMatched} of {totalVisible}
                </span>
              )}
            </div>
            {allProjects.length > 0 && (
              <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Filter by project">
                <span className="text-xs font-bold uppercase tracking-wider text-muted mr-1">Projects</span>
                {allProjects.map((proj) => {
                  const active = selectedProjects.includes(proj);
                  return (
                    <button
                      key={proj}
                      type="button"
                      aria-pressed={active}
                      onClick={() => toggleProject(proj)}
                      className={`min-h-11 rounded-full border px-3.5 py-1.5 text-sm font-semibold cursor-pointer transition-colors ${
                        active
                          ? "bg-accent text-accent-ink border-[color-mix(in_oklab,var(--color-ink)_35%,transparent)]"
                          : "bg-card text-ink-2 border-rule hover:border-ink-2"
                      }`}
                    >
                      {proj}
                    </button>
                  );
                })}
                {hasActiveFilters && (
                  <button
                    type="button"
                    onClick={clearFilters}
                    className="min-h-11 px-3 text-sm font-semibold text-muted underline underline-offset-4 hover:text-ink cursor-pointer"
                  >
                    Clear
                  </button>
                )}
              </div>
            )}
            {allProjects.length === 0 && hasActiveFilters && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={clearFilters}
                  className="min-h-11 px-3 text-sm font-semibold text-muted underline underline-offset-4 hover:text-ink cursor-pointer"
                >
                  Clear
                </button>
              </div>
            )}
          </section>

          {totalMatched === 0 ? (
            <div className="grid justify-items-center gap-3 rounded-[var(--radius-stock)] border border-dashed border-rule bg-card p-7 text-center">
              <p>No one matches your current filters.</p>
              <Button type="button" variant="secondary" size="sm" onClick={clearFilters}>
                Clear filters
              </Button>
            </div>
          ) : (
            <>
              {filteredCards.length > 0 && <p className="small">Tap a tag to open the card.</p>}
              <ul className="tags">
                {filteredCards.map((p) => <li key={p.id}><Person p={p} onClaim={onClaim} /></li>)}
                {filteredIncomplete.map((m) => <li key={m.id}><IncompleteTag m={m} /></li>)}
              </ul>
            </>
          )}
        </>
      )}
    </div>
  );
}

function NeedsAttentionPill() {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-[color-mix(in_oklab,var(--color-error)_14%,var(--color-card))] text-error border border-[color-mix(in_oklab,var(--color-error)_45%,transparent)]">
      <CircleAlert size={13} aria-hidden="true" />
      Needs attention
    </span>
  );
}

/** A member who hasn't filled in any card or wishlist details yet, shown muted in the grid. */
function IncompleteTag({ m }: { m: SharedSummary["incomplete"][number] }) {
  const line = [m.team, m.projects.join(", ")].filter(Boolean).join(" · ");
  return (
    <div
      className={`${tagClass("still")} ptag text-center items-center justify-items-center opacity-65 border border-dashed border-rule [--tag-bg:color-mix(in_oklab,var(--color-paper-2)_70%,var(--color-card))] bg-[color-mix(in_oklab,var(--color-paper-2)_70%,var(--color-card))] shadow-none cursor-default hover:!transform-none`}
      aria-label={`${m.name}, details missing`}
    >
      <strong style={{ "--chars": Math.max(...m.name.split(/[\s-]+/).map((w) => w.length)) } as CSSProperties}>{m.name}</strong>
      {line && <small>{line}</small>}
      <span className="mt-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold bg-[color-mix(in_oklab,var(--color-error)_10%,transparent)] text-error border border-dashed border-[color-mix(in_oklab,var(--color-error)_40%,transparent)]">
        <CircleAlert size={13} aria-hidden="true" />
        Details missing
      </span>
    </div>
  );
}

/** A person as a hanging tag. Tapping it opens their whole card as a bigger tag. */
function Person({ p, onClaim }: { p: SharedCard; onClaim: (personId: string, w: SharedCard["wishlist"][number]) => Promise<void> }) {
  const [copiedAddr, setCopiedAddr] = useState("");
  const [copiedPhone, setCopiedPhone] = useState("");
  const [claimErr, setClaimErr] = useState("");
  const [claimingId, setClaimingId] = useState<string | null>(null);
  const { about, allergies, pleaseNo } = p.card;
  const address = [p.card.address, p.country && COUNTRY[p.country]].filter(Boolean).join("\n");
  const phone = p.card.phone.trim();
  const where = p.card.address ? "Address" : "Country";
  const copyAddr = () => navigator.clipboard.writeText(address).then(() => setCopiedAddr("Copied"), () => setCopiedAddr("Couldn't copy. Select the text instead."));
  const copyPhone = () => navigator.clipboard.writeText(phone).then(() => setCopiedPhone("Copied"), () => setCopiedPhone("Couldn't copy. Select the number instead."));
  const claim = async (w: SharedCard["wishlist"][number]) => {
    setClaimErr("");
    setClaimingId(w.id);
    try {
      await onClaim(p.id, w);
    } catch (e) {
      setClaimErr(e instanceof ApiError && e.code === "already_claimed"
        ? "Someone else just marked this item as claimed."
        : "That didn't save. Try again.");
    } finally {
      setClaimingId(null);
    }
  };
  const field = (t: string, v: string, cls = "") => v && <div><dt className="small">{t}</dt><dd className={`whitespace-pre-wrap [overflow-wrap:anywhere] ${cls}`}>{v}</dd></div>;
  const line = [p.team, p.projects.join(", ")].filter(Boolean).join(" · "), wishes = p.wishlist.length;
  const giftedByMe = p.wishlist.filter((w) => w.buyingByMe).length;
  const giftedCount = p.wishlist.filter((w) => w.claimed).length;
  const giftLabel = giftedByMe > 0
    ? (giftedByMe > 1 ? `You're gifting · ${giftedByMe}` : "You're gifting this")
    : giftedCount > 0
      ? (wishes > 1 ? `Someone is gifting · ${giftedCount}/${wishes}` : "Someone is gifting this")
      : "";
  return (
    <Dialog onOpenChange={() => { setCopiedAddr(""); setCopiedPhone(""); setClaimErr(""); }}>
      <DialogTrigger className={`${tagClass("still")} ptag text-center justify-items-center`}>
        <strong style={{ "--chars": Math.max(...p.name.split(/[\s-]+/).map((w) => w.length)) } as CSSProperties}>{p.name}</strong>
        {line && <small>{line}</small>}
        {wishes > 0 && <small>{wishes} {wishes === 1 ? "wish" : "wishes"}</small>}
        {giftLabel && <Badge variant="mint" className="mt-1">{giftLabel}</Badge>}
        {p.needsAttention && <div className="mt-1"><NeedsAttentionPill /></div>}
      </DialogTrigger>
      <DialogContent aria-describedby={undefined} className="tagpop top-0 my-auto h-fit max-h-dvh rounded-none bg-transparent bg-none shadow-none px-4 pt-11 pb-5">
        <GiftTag className="m-0">
          <DialogClose asChild><Button type="button" variant="secondary" aria-label="Close" className="sticky top-3 z-2 justify-self-end size-11 min-h-11 p-0 -mt-12 -mb-12"><X size={20} aria-hidden="true" /></Button></DialogClose>
          <div className="grid gap-1 text-center min-w-0 [overflow-wrap:anywhere]">
            <DialogTitle className="text-2xl max-w-none">{p.name}</DialogTitle>
            {line && <p className="small">{line}</p>}
            {p.needsAttention && <div className="flex justify-center pt-1"><NeedsAttentionPill /></div>}
          </div>
          <dl className="grid gap-3 m-0">
            {address && (
              <div><dt className="small">{where}</dt>
                <dd className="grid gap-2 justify-items-start"><span className="whitespace-pre-wrap [overflow-wrap:anywhere]">{address}</span>
                  <span className="flex items-center gap-3"><Button type="button" variant="secondary" size="sm" onClick={copyAddr} aria-label={`Copy ${p.name}'s ${where.toLowerCase()}`}>Copy</Button>
                    <span className="small" role="status">{copiedAddr}</span></span></dd></div>
            )}
            {phone && (
              <div><dt className="small">Phone</dt>
                <dd className="grid gap-2 justify-items-start"><span className="tabular-nums [overflow-wrap:anywhere]">{phone}</span>
                  <span className="flex items-center gap-3"><Button type="button" variant="secondary" size="sm" onClick={copyPhone} aria-label={`Copy ${p.name}'s phone number`}>Copy</Button>
                    <span className="small" role="status">{copiedPhone}</span></span></dd></div>
            )}
            {field("About", about)}
            {field("Allergies", allergies)}
            {field("Please no", pleaseNo, "text-error")}
            {p.wishlist.length > 0 && (
              <div><dt className="small">Wishlist</dt>
                <dd className="grid gap-2">
                  <p className="small">{p.name} can't see what is marked here.</p>
                  <p className="err-text empty:hidden" role="alert">{claimErr}</p>
                  <ul className="wish">{p.wishlist.map((w) => (
                    <li key={w.id} className="flex-wrap">
                      <div className="flex-1 min-w-[min(100%,11rem)] [overflow-wrap:anywhere]">
                        <div className="font-semibold">{w.link ? <a href={w.link} target="_blank" rel="noopener noreferrer">{w.title}</a> : w.title}</div>
                        {w.link && linkHost(w.link) && <div className="small">Goes to {linkHost(w.link)}</div>}
                        {w.notes && <div className="small">{w.notes}</div>}
                      </div>
                      {w.price != null && <span className="tabular-nums whitespace-nowrap">{inr(w.price)}</span>}
                      {w.buyingByMe ? (
                        <div className="flex items-center gap-2">
                          <Badge variant="mint">You're gifting this</Badge>
                          <Button type="button" variant="secondary" size="sm" aria-label={`Cancel gifting ${w.title}`} disabled={claimingId === w.id} onClick={() => claim(w)}>Cancel</Button>
                        </div>
                      ) : w.claimed ? (
                        <Badge variant="mint">Someone is gifting this</Badge>
                      ) : (
                        <Button type="button" variant="secondary" size="sm" aria-label={`I'm gifting ${w.title}`} aria-pressed={false} disabled={claimingId === w.id} onClick={() => claim(w)}>I'm gifting this</Button>
                      )}
                    </li>))}</ul></dd></div>
            )}
          </dl>
        </GiftTag>
      </DialogContent>
    </Dialog>
  );
}
