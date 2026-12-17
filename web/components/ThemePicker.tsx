import { useEffect, useLayoutEffect } from "react";

export type ThemeValue = "hum" | "christmas" | "diwali" | "winter";

// Swatch colours are literal on purpose: they preview a theme that isn't applied yet (its light button colour and one more).
const THEMES: Record<ThemeValue, { title: string; line: string; swatch: [string, string] }> = {
  hum: { title: "Hum", line: "Cream paper and pear yellow. No decoration.", swatch: ["oklch(87% 0.175 96)", "oklch(70% 0.2 22)"] },
  christmas: { title: "Christmas", line: "Pine garland, twinkling lights and red bows.", swatch: ["oklch(50% 0.19 26)", "oklch(45% 0.12 152)"] },
  diwali: { title: "Diwali", line: "Marigolds, lamps and gold arches.", swatch: ["oklch(80% 0.16 68)", "oklch(50% 0.19 350)"] },
  winter: { title: "Winter", line: "Icicles, snowflakes and falling snow.", swatch: ["oklch(43% 0.13 252)", "oklch(84% 0.075 225)"] },
};

// The browser's own bar, light then dark: --band in themes.css, as hex.
const BAR: Partial<Record<ThemeValue, [string, string]>> = { christmas: ["#00301a", "#05122e"], diwali: ["#420433", "#190115"], winter: ["#002e59", "#010c24"] };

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
  // Before paint: the header draws its decoration in the same render, and needs these colours under it.
  useLayoutEffect(() => {
    const bar = t && BAR[t];
    if (!bar) return;
    const el = document.documentElement, metas = [...document.querySelectorAll<HTMLMetaElement>("meta[data-scheme]")], plain = metas.map((m) => m.content);
    el.dataset.groupTheme = t;
    for (const m of metas) m.content = bar[m.dataset.scheme === "dark" ? 1 : 0]; // ThemeToggle owns their `media`
    return () => { delete el.dataset.groupTheme; metas.forEach((m, i) => { m.content = plain[i]; }); };
  }, [t]);
  return t;
}
