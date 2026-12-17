import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api, type Me } from "../api";
import { ThemeToggle } from "./ThemeToggle";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle,
} from "@/components/ui/alert-dialog";

// Who is signed in, once per page load. Plain fetch, not api(): a signed-out visitor
// on the privacy page must not be sent to the landing page. Only a user or a 401 is
// kept; a 5xx or a dropped request clears the promise so the next top bar retries.
let known: Me | null | undefined;
let mePromise: Promise<Me | null> | undefined;
const getMe = () =>
  (mePromise ??= fetch("/api/me")
    .then(async (r) => {
      if (r.ok) return (known = (await r.json()) as Me);
      if (r.status === 401) return (known = null);
      throw new Error(String(r.status));
    })
    .catch(() => { mePromise = undefined; return null; }));

/** Wordmark, an optional context (group name, back link), then theme and account. One row; under 900px a context goes on a second line. */
export function Topbar({ home = "/groups", children }: { home?: string; children?: ReactNode }) {
  // `known` skips the placeholder on remounts once /api/me has answered.
  const [me, setMe] = useState<Me | null | undefined>(known);
  useEffect(() => { if (known === undefined) getMe().then(setMe); }, []);
  return (
    <header className="topbar">
      <Link className="wordmark me-auto" to={home}>Secret Santa</Link>
      <div className={`flex-1 min-w-0 flex flex-wrap items-center gap-x-2 gap-y-1 ps-1${children ? " max-d:order-last max-d:basis-full max-d:ps-0" : ""}`}>
        {children && <span className="h-6 w-px shrink-0 bg-muted max-d:hidden" aria-hidden="true" />}
        {children}
      </div>
      <ThemeToggle />
      {me === undefined ? <span className="size-11 shrink-0" aria-hidden="true" /> : me && <AccountMenu me={me} />}
    </header>
  );
}

/** Disclosure, not an ARIA menu: Tab moves through it, Escape or a click outside closes it. */
function AccountMenu({ me }: { me: Me }) {
  const [open, setOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  const signOutAll = () => {
    setError("");
    api("POST", "/auth/logout-all").then(() => location.assign("/"), () => setError("That didn't go through. Try again."));
  };
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [open]);
  return (
    <div ref={wrap} className="relative shrink-0"
      onKeyDown={(e) => { if (e.key === "Escape" && open) { setOpen(false); button.current?.focus(); } }}
      onBlur={(e) => { if (e.relatedTarget && !wrap.current?.contains(e.relatedTarget)) setOpen(false); }}>
      <button ref={button} type="button" aria-expanded={open} aria-controls={id} onClick={() => { setError(""); setOpen(!open); }}
        className="inline-flex items-center justify-center gap-2 min-h-11 min-w-11 px-2 rounded-stock border-0 bg-transparent text-ink-2 font-semibold cursor-pointer hover:bg-paper-3 active:bg-rule">
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" />
        </svg>
        <span className="sr-only min-[520px]:not-sr-only">Account</span>
      </button>
      <div id={id} hidden={!open} className="card absolute end-0 top-full mt-2 z-20 w-72 max-w-[calc(100vw-2rem)] p-4 grid gap-3">
        <p className="small">Signed in as <span className="text-ink font-semibold [overflow-wrap:anywhere]">{me.name}</span><span className="block [overflow-wrap:anywhere]">{me.email}</span></p>
        <Button variant="ghost" size="sm" asChild><Link to="/privacy" onClick={() => setOpen(false)}>Privacy notice</Link></Button>
        <Button variant="secondary" size="sm" type="button" onClick={signOut}>Sign out</Button>
        <Button variant="ghost" size="sm" type="button" onClick={signOutAll}>Sign out everywhere</Button>
        {error && <p className="err-text" role="alert">{error}</p>}
        <Button variant="ghost" size="sm" className="text-error" type="button"
          onClick={() => { setOpen(false); setDeleting(true); }}>Delete my account</Button>
      </div>
      <DeleteAccount open={deleting} onOpenChange={setDeleting} onClosed={() => button.current?.focus()} />
    </div>
  );
}

export async function signOut() {
  await fetch("/auth/logout", { method: "POST" }).catch(() => {});
  location.assign("/");
}

/** Opened from the account menu, which has closed by then: focus goes back to its button (onClosed). */
function DeleteAccount({ open, onOpenChange, onClosed }: { open: boolean; onOpenChange: (o: boolean) => void; onClosed: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const remove = async () => {
    setBusy(true);
    setError("");
    try {
      await api("DELETE", "/api/me");
      location.assign("/");
    } catch {
      setError("That didn't go through. Nothing was deleted. Try again.");
      setBusy(false);
    }
  };
  return (
    <AlertDialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <AlertDialogContent onEscapeKeyDown={(e) => busy && e.preventDefault()}
        onCloseAutoFocus={(e) => { e.preventDefault(); onClosed(); }}>
        <AlertDialogTitle>Delete your account?</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <ul className="grid gap-2 m-0 pl-5 list-disc">
            <li>You leave every group you're in.</li>
            <li>If you're the only admin of a group, the person who joined it earliest takes over. A group with only you in it is deleted.</li>
            <li>If you're a Santa and the reveal hasn't happened, your giftee is flagged to the group's admins for a backup gift once gifts are overdue. Close to the exchange, they ask for one on their own card instead.</li>
            <li>This can't be undone.</li>
          </ul>
        </AlertDialogDescription>
        {error && <p className="err-text" role="alert">{error}</p>}
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Keep my account</AlertDialogCancel>
          {/* plain Button, not AlertDialog.Action (which closes): the dialog must stay open to show an error */}
          <Button type="button" onClick={remove} disabled={busy}>{busy ? "Deleting…" : "Delete my account"}</Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
