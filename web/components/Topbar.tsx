import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { ThemeToggle } from "./ThemeToggle";
import { Button } from "@/components/ui/button";
import {
  AlertDialog, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogTitle, AlertDialogTrigger,
} from "@/components/ui/alert-dialog";

export function Topbar({ home = "/groups", children }: { home?: string; children?: ReactNode }) {
  return (
    <header className="topbar">
      <Link className="wordmark" to={home}>Secret Santa</Link>
      <ThemeToggle />
      {children}
    </header>
  );
}

export async function signOut() {
  await fetch("/auth/logout", { method: "POST" }).catch(() => {});
  location.assign("/");
}

export function DeleteAccount() {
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
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button variant="ghost">Delete my account</Button>
      </AlertDialogTrigger>
      <AlertDialogContent onEscapeKeyDown={(e) => busy && e.preventDefault()}>
        <AlertDialogTitle>Delete your account?</AlertDialogTitle>
        <AlertDialogDescription asChild>
          <ul className="grid gap-2 m-0 pl-5 list-disc">
            <li>You leave every group you're in.</li>
            <li>If you're the only admin of a group, the person who joined it earliest takes over. A group with only you in it is deleted.</li>
            <li>If you're a Santa and the reveal hasn't happened, your giftee is flagged to the group's admins for a backup gift once gifts are overdue.</li>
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
