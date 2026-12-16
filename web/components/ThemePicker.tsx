import { useEffect } from "react";

export type ThemeValue = "hum" | "christmas" | "diwali" | "winter";

// Swatch colours are literal on purpose: they preview a theme that isn't applied yet (light --color-accent, --color-accent-3).
const THEMES: Record<ThemeValue, { title: string; line: string; swatch: [string, string] }> = {
  hum: { title: "Hum", line: "Cream paper and pear yellow.", swatch: ["oklch(87% 0.175 96)", "oklch(70% 0.2 22)"] },
  christmas: { title: "Christmas", line: "Pine green and holly red.", swatch: ["oklch(80% 0.13 145)", "oklch(68% 0.19 25)"] },
  diwali: { title: "Diwali", line: "Marigold and magenta.", swatch: ["oklch(82% 0.15 70)", "oklch(68% 0.2 350)"] },
  winter: { title: "Winter", line: "Icy blue and berry.", swatch: ["oklch(86% 0.07 225)", "oklch(70% 0.15 5)"] },
};

/** The group's look: an uncontrolled radio group named "theme". */
export function ThemePicker({ value = "hum" }: { value?: ThemeValue }) {
  return (
    <fieldset className="grid gap-1 min-w-0 border-0 p-0 m-0">
      <legend className="text-base font-semibold text-ink mb-1 p-0">Theme</legend>
      {(Object.keys(THEMES) as ThemeValue[]).map((t) => (
        <label key={t} className="flex gap-3 items-start min-h-11 py-1 cursor-pointer text-base text-ink">
          <input type="radio" name="theme" value={t} defaultChecked={t === value} className="mt-1 size-5 flex-none accent-[var(--color-ink)] focus-visible:outline-2 focus-visible:outline-offset-2" />
          <span>
            <b className="flex gap-2 items-center font-semibold">
              {THEMES[t].title}
              <span aria-hidden="true" className="inline-flex gap-1">
                {THEMES[t].swatch.map((c) => <span key={c} className="size-4 rounded-full" style={{ background: c }} />)}
              </span>
            </b>
            <span className="small">{THEMES[t].line}</span>
          </span>
        </label>
      ))}
    </fieldset>
  );
}

const seen = new Map<string, ThemeValue>();

/**
 * Sets <html data-group-theme> while a group page is mounted (see themes.css). Hum is the default look: no attribute.
 * With an id, each group's last theme is remembered, so moving between its pages (separate routes) doesn't flash plain
 * before the group loads. Returns the theme in effect.
 */
export function useGroupTheme(theme: ThemeValue | undefined, id?: string) {
  const t = theme ?? (id ? seen.get(id) : undefined);
  useEffect(() => { if (theme && id) seen.set(id, theme); }, [theme, id]);
  useEffect(() => {
    const el = document.documentElement;
    if (t && t !== "hum") el.dataset.groupTheme = t;
    else delete el.dataset.groupTheme;
    return () => { delete el.dataset.groupTheme; };
  }, [t]);
  return t;
}
