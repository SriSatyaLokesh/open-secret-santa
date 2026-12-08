import { useState } from "react";

type Mode = "system" | "light" | "dark";
const NEXT: Record<Mode, Mode> = { system: "light", light: "dark", dark: "system" };
const ICON: Record<Mode, string> = {
  system: "M4 5h16v11H4zM9 20h6M12 16v4", // monitor
  light: "M12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4", // sun
  dark: "M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z", // moon
};

// index.html applies the stored theme before paint; this only reads and changes it.
const stored = (): Mode => {
  const t = document.documentElement.dataset.theme;
  return t === "light" || t === "dark" ? t : "system";
};

/** One button cycling System -> Light -> Dark. "System" removes data-theme so the
 *  prefers-color-scheme media query in dark.css decides. */
export function ThemeToggle() {
  const [mode, setMode] = useState(stored);
  const cycle = () => {
    const m = NEXT[mode];
    const root = document.documentElement;
    if (m === "system") delete root.dataset.theme;
    else root.dataset.theme = m;
    // theme-color metas in index.html: follow the media query, or pin the forced one
    for (const meta of document.querySelectorAll<HTMLMetaElement>("meta[data-scheme]"))
      meta.media = m === "system" ? `(prefers-color-scheme: ${meta.dataset.scheme})` : meta.dataset.scheme === m ? "all" : "not all";
    try {
      if (m === "system") localStorage.removeItem("theme");
      else localStorage.setItem("theme", m);
    } catch {} // storage blocked: the choice still holds for this page
    setMode(m);
  };
  const label = `Theme: ${mode}. Switch to ${NEXT[mode]}.`;
  return (
    <button type="button" onClick={cycle} aria-label={label} title={label}
      className="inline-flex items-center justify-center gap-1.5 min-w-11 h-11 sm:px-2 shrink-0 rounded-stock border-0 bg-transparent text-ink-2 cursor-pointer hover:bg-paper-3 active:bg-rule">
      <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d={ICON[mode]} />
      </svg>
      <span className="hidden sm:inline text-sm font-semibold capitalize">{mode}</span>
    </button>
  );
}
