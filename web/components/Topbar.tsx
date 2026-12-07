import { useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { api } from "../api";
import { ThemeToggle } from "./ThemeToggle";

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
  const box = useRef<HTMLDialogElement>(null);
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
    <>
      <button className="quiet" type="button" onClick={() => box.current?.showModal()}>Delete my account</button>
      <dialog ref={box} className="sheet" aria-labelledby="del-h">
        <div className="grid gap-4">
          <h2 id="del-h" className="text-xl">Delete your account?</h2>
          <ul className="grid gap-2 m-0 pl-5">
            <li>You leave every group you're in.</li>
            <li>If you run a group, the person who joined it earliest takes over. A group with only you in it is deleted.</li>
            <li>If you're a Santa and the reveal hasn't happened, your giftee is flagged to the organizer for a backup gift.</li>
            <li>This can't be undone.</li>
          </ul>
          {error && <p className="err-text" role="alert">{error}</p>}
          <div className="flex flex-wrap gap-3 justify-end">
            <button className="btn" type="button" onClick={() => box.current?.close()} autoFocus>Keep my account</button>
            <button className="btn btn--primary" type="button" onClick={remove} disabled={busy}>{busy ? "Deleting…" : "Delete my account"}</button>
          </div>
        </div>
      </dialog>
    </>
  );
}
