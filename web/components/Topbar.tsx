import type { ReactNode } from "react";
import { Link } from "react-router-dom";

export function Topbar({ home = "/groups", children }: { home?: string; children?: ReactNode }) {
  return (
    <header className="topbar">
      <Link className="wordmark" to={home}>Secret Santa</Link>
      {children}
    </header>
  );
}

export async function signOut() {
  await fetch("/auth/logout", { method: "POST" }).catch(() => {});
  location.assign("/");
}
