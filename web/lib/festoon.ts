export type FestiveTheme = "christmas" | "diwali" | "winter";
export type Festoon = { top: string; edge: string; snow: { left: number; size: number; duration: number; delay: number }[] };

/** Fixed seed, so a header draws the same on every page and every redraw. */
const random = (s: number) => () => (s = (s * 16807) % 2147483647) / 2147483647;
const r1 = (v: number) => +v.toFixed(1);
const range = (n: number) => [...Array(n).keys()];

const flower = (x: number, y: number, r: number, petal: string, heart: string) =>
  `<g transform="translate(${x} ${y}) scale(${r / 10})">${range(9).map((i) => `<circle cx="${r1(7 * Math.cos(i * 0.698))}" cy="${r1(7 * Math.sin(i * 0.698))}" r="3.8" fill="${petal}"/>`).join("")}<circle r="7.4" fill="${heart}"/><circle r="4.4" fill="${petal}"/><circle r="1.8" fill="${heart}"/></g>`;

const flake = (x: number, y: number, r: number) =>
  `<g transform="translate(${x} ${y}) scale(${r / 26})"><g class="sp"><path d="M0-26V26M-22-13L22 13M-22 13L22-13M-7-23L0-16L7-23M-7 23L0 16L7 23M-23-5L-14-8L-16-17M23 5L14 8L16 17M-23 5L-14 8L-16 17M23-5L14-8L16-17" fill="none" stroke="#fff" stroke-width="3.4" stroke-linecap="round"/></g></g>`;

const bow = (x: number, y: number, k: number) =>
  `<g transform="translate(${x} ${y}) scale(${k})"><path d="M-2 4L-16 34L-7 31L-3 38L4 6ZM2 4L16 34L7 31L3 38L-4 6Z" fill="#8e1b22"/><path d="M0 0C-10-18-34-20-34-4C-34 12-12 12 0 2C12 12 34 12 34-4C34-20 10-18 0 0Z" fill="#cf3034"/><path d="M-6-1C-14-9-26-10-27-3C-25 4-14 4-6 1ZM6-1C14-9 26-10 27-3C25 4 14 4 6 1Z" fill="#8e1b22"/><rect x="-7" y="-7" width="14" height="15" rx="5" fill="#cf3034"/><path d="M-3-4V4" stroke="#fff8" stroke-width="2" stroke-linecap="round"/></g>`;

const lamp = (x: number, y: number, k: number) =>
  `<g transform="translate(${x} ${y}) scale(${k})"><circle class="tw" cy="-12" r="30" fill="url(#festoon-glow)"/><g class="fl"><path d="M0-30C9-18 9-8 0-3C-9-8-9-18 0-30Z" fill="#ff9d1c"/><path d="M0-20C4-13 4-8 0-4C-4-8-4-13 0-20Z" fill="#fff3b0"/></g><path d="M-20-4H20C18 9 9 14 0 14S-18 9-20-4Z" fill="#c96a1b"/><path d="M-20-4H20C19 0 10 2 0 2S-19 0-20-4Z" fill="#f2b441"/><path d="M-12 6Q0 12 12 6" stroke="#f9d77e" stroke-width="2" fill="none" stroke-dasharray="1 4" stroke-linecap="round"/></g>`;

const NEEDLES = ["#1f6b3f", "#2f8f55", "#58b274"];
const BULBS = ["#ff4b3e", "#ffd23f", "#4fc3ff", "#ff8bd0", "#7be36b"];

/**
 * A group header's decoration, from web/prototype/themes.html. `top` (the garland) and `edge` (trees, arches or drifts
 * along the bottom) are the contents of SVGs with view boxes `0 0 {width} 112` and `0 0 {width} 58`.
 * The classes tw, fl and sp are animated in themes.css.
 */
export function festoon(theme: FestiveTheme, width: number): Festoon {
  const W = width, n = Math.max(2, Math.round(W / 195)), w = W / n, r = random(7), z = random(11);
  /** A point on swag i, t from 0 to 1 along it. */
  const at = (i: number, t: number) => [r1(i * w + t * w), r1(6 + 200 * t * (1 - t))] as const;
  const hill = (y: number, a: number, fill: string, opacity = 1) => {
    let d = `M0 58V${y}`;
    for (let x = 0; x < W; x += 150) d += `q37 ${-a} 75 0t75 0`;
    return `<path d="${d}V58Z" fill="${fill}" opacity="${opacity}"/>`;
  };
  let top = "", edge = "";

  if (theme === "christmas") {
    const p = ["", "", ""];
    for (let i = 0; i < n; i++) for (let t = 0; t < 1; t += 4.5 / w) {
      const [x, y] = at(i, t);
      for (let k = 0; k < 4; k++) {
        const a = r() * 6.283, l = 9 + r() * 8;
        p[k % 3] += `M${x} ${y}l${r1(Math.cos(a) * l)} ${r1(Math.sin(a) * l * 0.85 + 2)}`;
      }
    }
    NEEDLES.forEach((c, k) => (top += `<path d="${p[k]}" stroke="${c}" stroke-width="2.2" stroke-linecap="round" fill="none"/>`));
    let q = 0;
    for (let i = 0; i < n; i++) for (const t of [0.16, 0.33, 0.5, 0.67, 0.84]) {
      const [x, y] = at(i, t), f = BULBS[q % 5];
      top += `<g transform="translate(${x} ${r1(y + 9)})"><circle class="tw" cy="11" r="21" fill="${f}" fill-opacity=".36" style="animation-delay:${-r1((q * 0.53) % 2.4)}s"/><rect x="-4" y="-4" width="8" height="7" rx="2" fill="#d8b04c"/><path d="M0 24C-9 17-8 3 0 3S9 17 0 24Z" fill="${f}"/><path d="M-3 8Q-4 12-2 16" stroke="#fffc" stroke-width="2" stroke-linecap="round" fill="none"/></g>`;
      q++;
    }
    for (let i = 0; i <= n; i++) top += bow(r1(i * w), 16, i % n ? 0.92 : 1.1);

    for (let x = -8; x < W + 10; x += 17 + z() * 24) {
      const h = 24 + z() * 26, b = h * 0.36, v = (k: number) => r1(b * k), u = (k: number) => r1(-h * k);
      edge += `<path transform="translate(${r1(x)} 52)" d="M0 ${u(1)}L${v(0.55)} ${u(0.62)}H${v(0.3)}L${v(0.8)} ${u(0.3)}H${v(0.45)}L${v(1)} 0H${v(-1)}L${v(-0.45)} ${u(0.3)}H${v(-0.8)}L${v(-0.3)} ${u(0.62)}H${v(-0.55)}Z" fill="var(${z() > 0.5 ? "--tree-1" : "--tree-2"})"/>`;
    }
    edge += hill(46, 9, "var(--ridge)") + hill(51, 9, "var(--color-paper)");
  }

  if (theme === "diwali") {
    top = '<defs><radialGradient id="festoon-glow"><stop stop-color="#ffd978" stop-opacity=".85"/><stop offset="1" stop-color="#ffb02e" stop-opacity="0"/></radialGradient></defs>';
    const N = Math.round(w / 13);
    for (let i = 0; i < n; i++) for (let j = 0; j <= N; j++) {
      const [x, y] = at(i, j / N), g = (j >> 1) % 2;
      top += flower(x, y, 10, g ? "#ff8a00" : "#ffc21a", g ? "#e85d04" : "#f59e0b");
    }
    for (let i = 0; i <= n; i++) {
      const x = r1(i * w);
      top += [-1, 1, 0].map((k) => `<path transform="translate(${x} 10) rotate(${k * 26})" d="M0 0C12 14 10 32 0 46C-10 32-12 14 0 0Z" fill="${k ? "#2f8f4e" : "#46ad63"}"/>`).join("") + flower(x, 12, 13, "#ff5d8f", "#d81b60");
    }
    for (let i = 0; i < n; i++) {
      const [x, y] = at(i, 0.5);
      top += `<path d="M${r1(x - 15)} ${y + 35}L${x} ${y + 8}L${r1(x + 15)} ${y + 35}" stroke="#f2b441" stroke-width="1.5" fill="none"/>` + lamp(x, y + 38, 0.82);
    }

    const m = Math.round(W / 62), q = W / m, A = range(m);
    const d = A.map((i) => `C${r1((i + 0.16) * q)} 20 ${r1((i + 0.36) * q)} 24 ${r1((i + 0.5) * q)} 8C${r1((i + 0.64) * q)} 24 ${r1((i + 0.84) * q)} 20 ${r1((i + 1) * q)} 40`).join("");
    edge = `<path d="M0 58V40${d}V58Z" fill="var(--color-paper)"/><path d="M0 40${d}" fill="none" stroke="#e8a92e" stroke-width="3"/>` + A.map((i) => `<circle cx="${r1((i + 0.5) * q)}" cy="31" r="3.5" fill="#d81b60"/><circle cx="${r1(i * q)}" cy="38" r="5" fill="#e8a92e"/>`).join("");
  }

  if (theme === "winter") {
    top = '<defs><linearGradient id="festoon-ice" x2="0" y2="1"><stop stop-color="#fff"/><stop offset="1" stop-color="#a9dcf7" stop-opacity=".75"/></linearGradient></defs>';
    for (let x = 10; x < W; x += 15 + r() * 19) {
      const h = 24 + r() * r() * 62, v = 4 + r() * 3.5;
      top += `<path d="M${r1(x - v)} 12C${r1(x - v * 0.8)} ${r1(h * 0.5 + 12)} ${r1(x - 1)} ${r1(h)} ${r1(x)} ${r1(h + 14)}C${r1(x + 1)} ${r1(h)} ${r1(x + v * 0.8)} ${r1(h * 0.5 + 12)} ${r1(x + v)} 12Z" fill="url(#festoon-ice)"/><path d="M${r1(x - v * 0.3)} 20V${r1(h * 0.6 + 12)}" stroke="#fffc" stroke-width="1.3"/>`;
    }
    for (let i = 0; i < n; i++) {
      const x = r1((i + 0.5) * w), y = i % 2 ? 66 : 82;
      top += `<path d="M${x} 10V${y - 18}" stroke="#e8f3fb" stroke-width="1.5"/>` + flake(x, y, i % 2 ? 17 : 21);
    }
    let d = `M0 0H${W}V16`, px = W;
    while (px > 0) {
      const x = Math.max(0, px - 30 - r() * 34);
      d += `Q${r1((px + x) / 2)} ${r1(22 + r() * 16)} ${r1(x)} 15`;
      px = x;
    }
    top += `<path d="${d}V0Z" fill="#fff"/>`;

    edge = hill(30, 22, "#fff", 0.32) + hill(42, 16, "var(--color-paper)");
  }

  const s = random(13); // its own stream: the garland uses more numbers on a wider header, which would reshuffle the flakes
  const snow = theme !== "winter" ? [] : range(Math.min(46, Math.round(W / 16))).map(() => ({
    size: r1(2 + s() * 5), left: r1(s() * 100), duration: r1(6 + s() * 8), delay: -r1(s() * 14),
  }));
  return { top, edge, snow };
}
