import { loadTrouble } from "../../api";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import type { TabProps } from "../Group";

export type Named = { id: string; name: string };
// Counts and name lists; who has opened is only a count. Nothing here pairs a Santa with a giftee, and nothing below derives it.
export type Board = { joined: number; sittingOut: number; opened: number; notFilled: number; pendingRequests: number; sent: number; received: number; confirmed: number; overdue: number; needsBackup: Named[]; missingDetails?: Named[] };

export const whatsApp = (text: string) => `https://wa.me/?text=${encodeURIComponent(text)}`;
/** A reminder that names nobody, so it can go to one person or the whole group. */
export const reminder = (group: TabProps["group"]) =>
  whatsApp(`A quick reminder to check in on our Secret Santa group ${group.name} when you get a minute: ${location.origin}/g/${group.id}`);

export const LoadFailed = ({ error, retry }: { error: unknown; retry: () => void }) => (
  <Alert variant="error" role="alert" className="d:max-w-[62ch]">
    <h1 className="text-xl max-w-none">We couldn't load the board</h1>
    <p className="muted">{loadTrouble(error)}</p>
    <Button type="button" onClick={retry}>Try again</Button>
  </Alert>
);

export const Loading = () => (
  <div className="grid gap-4" aria-busy="true" role="status">
    <span className="sr-only">Loading the board…</span>
    <Skeleton className="h-9 w-3/5" /><Skeleton className="h-[140px] rounded-card" /><Skeleton className="h-[90px]" /><Skeleton className="h-[140px]" />
  </div>
);

/** An inline yes/no step. "Not yet" closes it and puts focus back on the button with id `back`. */
export function Confirm({ text, yes, onYes, onNo, primary, busy, back }: {
  text: string; yes: string; onYes: () => void; onNo: () => void; primary: boolean; busy: boolean; back: string;
}) {
  return (
    <div className="confirm" role="group" aria-label="Confirm">
      <p>{text}</p>
      <div className="flex flex-wrap gap-2">
        <Button variant={primary ? "default" : "secondary"} type="button" disabled={busy} onClick={onYes} autoFocus>{yes}</Button>
        <Button variant="secondary" type="button" onClick={() => { onNo(); requestAnimationFrame(() => document.getElementById(back)?.focus()); }}>Not yet</Button>
      </div>
    </div>
  );
}
