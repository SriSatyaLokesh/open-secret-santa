import { loadTrouble } from "../../api";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export type Named = { id: string; name: string };
// Counts and name lists. Nothing here pairs a Santa with a giftee, and nothing below derives it.
export type Board = { joined: number; sittingOut: number; opened: number; notFilled: number; pendingRequests: number; sent: number; received: number; confirmed: number; overdue: number; notOpened: Named[]; needsBackup: Named[]; missingAddress?: Named[] };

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
