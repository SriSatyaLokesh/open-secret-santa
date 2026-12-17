import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { festoon, type FestiveTheme } from "../lib/festoon";
import { Topbar } from "./Topbar";
import type { ThemeValue } from "./ThemePicker";

/**
 * The header of every group page (top bar, then the section nav) above the body.
 * `theme` is the group's look: any but Hum puts the header on a decorated band.
 * `full`: the page isn't a column, so the decoration is full size (about 60% elsewhere, to keep the cards near the top).
 */
export function GroupShell({ theme, full, name, nav, busy, children }: { theme?: ThemeValue; full?: boolean; name?: ReactNode; nav?: ReactNode; busy?: boolean; children: ReactNode }) {
  return (
    <div className="shell">
      <div className="ghead" data-full={full || undefined}>
        {theme && theme !== "hum" && <Decoration theme={theme} full={full} />}
        <Topbar>{name}</Topbar>
        {nav}
      </div>
      <main id="main" tabIndex={-1} className="grid gap-(--space-lg) min-w-0" aria-busy={busy || undefined} aria-label={busy ? "Loading the group" : undefined}>{children}</main>
    </div>
  );
}

/** The garland, the edge along the bottom and the snow, behind the header's content. Sizes: --gar and --edge-h in themes.css. */
function Decoration({ theme, full }: { theme: FestiveTheme; full?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(() => document.documentElement.clientWidth);
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, []);
  const { top, edge, w, wEdge, snow } = useMemo(() => {
    const at = (scale: number) => Math.round(Math.max(width, 240) / scale);
    const w = at(full ? 1 : 0.6), wEdge = at(full ? 1 : 0.7);
    const a = festoon(theme, w);
    return { top: a.top, edge: (wEdge === w ? a : festoon(theme, wEdge)).edge, w, wEdge, snow: a.snow.slice(0, Math.round(width / 16)) };
  }, [theme, full, width]);
  // dangerouslySetInnerHTML is safe here: festoon() builds the markup from a theme key and a number, never from anything typed.
  return (
    <div ref={ref} className="festoon" aria-hidden="true">
      <div className="snow">
        {snow.map((f, i) => <i key={i} style={{ left: `${f.left}%`, width: f.size, height: f.size, animationDuration: `${f.duration}s`, animationDelay: `${f.delay}s` }} />)}
      </div>
      <svg className="gar" viewBox={`0 0 ${w} 112`} preserveAspectRatio="none" dangerouslySetInnerHTML={{ __html: top }} />
      <svg className="edge" viewBox={`0 0 ${wEdge} 58`} preserveAspectRatio="none" dangerouslySetInnerHTML={{ __html: edge }} />
    </div>
  );
}
