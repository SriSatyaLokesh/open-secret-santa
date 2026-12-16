import type { FestiveTheme } from "./festoon";

type Piece = { x: number; y: number; vx: number; vy: number; gravity: number; drag: number; color: string; r: number; from: number; life: number; angle: number; spin: number };

const COLORS = {
  christmas: ["#e23a33", "#2f9e58", "#f5c84b", "#fff"],
  diwali: ["#ffb703", "#ff5d8f", "#fb8500", "#ffe9a8", "#b16cff"],
  winter: ["#fff", "#d8effc", "#9fd3f2"],
};
const { random, sin, cos, min } = Math;

/**
 * Confetti (Christmas), fireworks (Diwali) or a flurry (Winter) when a reveal opens, from web/prototype/themes.html.
 * Draws on its own canvas over the page and removes it at the end; the returned function stops it early.
 * Nothing for Hum or under reduced motion. Speeds and lives are in 60ths of a second.
 */
export function burst(theme: FestiveTheme | "hum", from: Element): () => void {
  const still = () => {};
  if (theme === "hum" || matchMedia("(prefers-reduced-motion: reduce)").matches) return still;
  const canvas = document.createElement("canvas"), x = canvas.getContext("2d");
  if (!x) return still;
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:50;pointer-events:none";
  document.body.appendChild(canvas);

  const D = min(2, devicePixelRatio || 1), W = (canvas.width = canvas.clientWidth * D), H = (canvas.height = canvas.clientHeight * D);
  const box = from.getBoundingClientRect(), colors = COLORS[theme], any = () => colors[Math.floor(random() * colors.length)];
  let pieces: Piece[] = [];
  if (theme === "winter")
    for (let i = 0; i < 190; i++) pieces.push({ x: random() * W, y: (random() * 1.15 - 0.8) * H, vx: (random() - 0.3) * 1.6 * D, vy: (2.5 + random() * 3.5) * D, gravity: 0, drag: 1, color: any(), r: (2 + random() * 4.5) * D, from: 0, life: 270, angle: 0, spin: 0 });
  else {
    const fire = theme === "diwali";
    const add = (px: number, py: number, n: number, speed: number, up: number, o: Pick<Piece, "gravity" | "drag" | "from" | "life"> & { color?: string }) => {
      for (let i = 0; i < n; i++) {
        const a = random() * 6.283, s = speed * D * (fire ? 0.75 + random() * 0.35 : random());
        pieces.push({ ...o, x: px * D, y: py * D, vx: cos(a) * s, vy: sin(a) * s - up * D, gravity: o.gravity * D, color: o.color ?? any(), r: (2 + random() * 4) * D, angle: random() * 6, spin: (random() - 0.5) * 0.3 });
      }
    };
    if (fire) for (let i = 0; i < 8; i++) add(box.left + box.width * (0.02 + random() * 0.96), innerHeight * (0.14 + random() * 0.42), 62, 6.5, 0, { gravity: 0.045, drag: 0.965, color: colors[i % 5], from: i * 15, life: 78 });
    else add(box.left + box.width / 2, box.top + box.height / 2, 190, 15, 6, { gravity: 0.24, drag: 0.985, from: 0, life: 170 });
  }

  let raf = 0, last = 0, t = 0;
  const stop = () => { cancelAnimationFrame(raf); canvas.remove(); };
  const draw = (now: number) => {
    // By the clock, so it isn't twice as fast on a 120Hz screen; capped, so a hidden tab picks up where it left off.
    const dt = last ? min(3, (now - last) * 0.06) : 0;
    last = now;
    t += dt;
    pieces = pieces.filter((p) => t - p.from <= p.life);
    if (!pieces.length) return stop();
    x.clearRect(0, 0, W, H);
    for (const p of pieces) {
      const age = t - p.from;
      if (age < 0) continue;
      const k = p.drag ** dt;
      p.vx *= k; p.vy = p.vy * k + p.gravity * dt;
      p.x += p.vx * dt; p.y += p.vy * dt; p.angle += p.spin * dt;
      x.globalAlpha = min(1, (p.life - age) / 34);
      x.fillStyle = x.strokeStyle = p.color;
      if (theme === "diwali") { x.lineWidth = 2.6 * D; x.lineCap = "round"; x.beginPath(); x.moveTo(p.x - p.vx * 3, p.y - p.vy * 3); x.lineTo(p.x, p.y); x.stroke(); }
      else if (theme === "winter") { x.beginPath(); x.arc(p.x + sin(age / 22 + p.r) * 9 * D, p.y, p.r, 0, 7); x.fill(); }
      else { x.save(); x.translate(p.x, p.y); x.rotate(p.angle); x.fillRect(-p.r, -p.r * 0.6, p.r * 2.2, p.r * 1.3); x.restore(); }
    }
    raf = requestAnimationFrame(draw);
  };
  raf = requestAnimationFrame(draw);
  return stop;
}
