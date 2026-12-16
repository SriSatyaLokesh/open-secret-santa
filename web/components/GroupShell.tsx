import type { ReactNode } from "react";
import { Topbar } from "./Topbar";
import type { ThemeValue } from "./ThemePicker";

/**
 * The header of every group page (top bar, then the section nav) above the body.
 * `theme` is the group's look; the decoration that reads it lives in the header.
 * `full`: the page isn't a column, so the header and body span the full app width.
 */
export function GroupShell({ full, name, nav, busy, children }: { theme?: ThemeValue; full?: boolean; name?: ReactNode; nav?: ReactNode; busy?: boolean; children: ReactNode }) {
  return (
    <div className="shell">
      <div className="ghead" data-full={full || undefined}>
        <Topbar>{name}</Topbar>
        {nav}
      </div>
      <main id="main" tabIndex={-1} className="grid gap-(--space-lg) min-w-0" aria-busy={busy || undefined} aria-label={busy ? "Loading the group" : undefined}>{children}</main>
    </div>
  );
}
