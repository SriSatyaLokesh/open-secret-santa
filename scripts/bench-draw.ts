import { cryptoRng } from "../worker/env";
import { draw } from "../worker/draw";

const participants = Array.from({ length: 100 }, (_, i) => `u${i}`);
const projects = Object.fromEntries(
  Array.from({ length: 10 }, (_, p) => [`p${p}`, participants.slice(p * 10, p * 10 + 10)]),
);
const input = { participants, projects, neverPair: [] };

function bench(label: string, input: Parameters<typeof draw>[0]) {
  const ms: number[] = [];
  for (let i = 0; i < 200; i++) {
    const t = performance.now();
    draw(input, cryptoRng);
    ms.push(performance.now() - t);
  }
  ms.sort((a, b) => a - b);
  console.log(`${label}: median ${ms[100].toFixed(2)} ms, p95 ${ms[Math.floor(200 * 0.95)].toFixed(2)} ms`);
}

bench("typical", input);
// u0 may only give to u1 or u2
bench("constrained", { participants, projects, neverPair: participants.slice(3).map((u) => ["u0", u] as [string, string]) });
// truly impossible (mutual-only partner): worst case, burns the whole step budget
bench("impossible", { participants, projects, neverPair: participants.slice(2).map((u) => ["u0", u] as [string, string]) });
