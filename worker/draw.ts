export type Rng = () => number;
export interface DrawInput { participants: string[]; projects: Record<string, string[]>; neverPair: Array<[string, string]> }
export type DrawResult =
  | { ok: true; pairs: Array<{ santa: string; giftee: string }>; projectPairs: number }
  | { ok: false; reason: "too_few" | "impossible" };

/** Member lists (participants only) of projects with >= 5 participants. */
export function countedProjects(input: DrawInput): string[][] {
  const inDraw = new Set(input.participants);
  return Object.values(input.projects)
    .map((m) => m.filter((u) => inDraw.has(u)))
    .filter((m) => m.length >= 5);
}

export function projectMates(userId: string, input: DrawInput): Set<string> {
  const mates = new Set<string>();
  for (const m of countedProjects(input)) if (m.includes(userId)) for (const u of m) mates.add(u);
  mates.delete(userId);
  return mates;
}

function shuffle<T>(a: T[], rng: Rng): T[] {
  a = [...a];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function draw(input: DrawInput, rng: Rng, budget = { attempts: 3, maxSteps: 1_500 }): DrawResult {
  const { participants } = input;
  const n = participants.length;
  if (n < 4) return { ok: false, reason: "too_few" };

  const never = new Map(participants.map((u) => [u, new Set<string>()]));
  for (const [a, b] of input.neverPair) if (a !== b && never.has(a) && never.has(b)) { never.get(a)!.add(b); never.get(b)!.add(a); }
  const allowed = (u: string) => n - 1 - never.get(u)!.size; // never-pair is symmetric: same count as santa and as giftee
  if (participants.some((u) => allowed(u) === 0)) return { ok: false, reason: "impossible" };
  const scarceSet = new Set(participants.filter((u) => allowed(u) * 4 < n)); // few possible partners: hand these out first
  const scarce = (u: string) => scarceSet.has(u);
  const mates = new Map(participants.map((u) => [u, projectMates(u, input)]));
  let best: { map: Map<string, string>; score: number } | null = null;
  let steps = 0;

  for (let attempt = 0; attempt < budget.attempts && steps <= budget.maxSteps; attempt++) {
    const order = shuffle(participants, rng).sort((a, b) => allowed(a) - allowed(b)); // most-constrained santa first (stable, so ties stay shuffled)
    const assigned = new Map<string, string>();
    const taken = new Set<string>();

    const dfs = (i: number): boolean => {
      if (i === n) return true;
      const santa = order[i];
      const m = mates.get(santa)!;
      const ok = participants.filter(
        (g) => !taken.has(g) && g !== santa && !never.get(santa)!.has(g) && assigned.get(g) !== santa,
      );
      // scarce giftees first, then project-mates, then others; each group drawn lazily (Fisher-Yates on demand) so rng is only spent on candidates tried
      const groups = [ok.filter(scarce), ok.filter((g) => !scarce(g) && m.has(g)), ok.filter((g) => !scarce(g) && !m.has(g))];
      for (const grp of groups) while (grp.length) {
        const j = Math.floor(rng() * grp.length);
        const g = grp[j];
        grp[j] = grp[grp.length - 1];
        grp.pop();
        if (++steps > budget.maxSteps) return false;
        assigned.set(santa, g);
        taken.add(g);
        if (dfs(i + 1)) return true;
        assigned.delete(santa);
        taken.delete(g);
      }
      return false;
    };

    if (dfs(0)) {
      const score = participants.filter((s) => mates.get(s)!.has(assigned.get(s)!)).length;
      if (!best || score > best.score) best = { map: assigned, score };
      if (score === n) break;
    }
  }

  if (!best) return { ok: false, reason: "impossible" };
  return { ok: true, pairs: participants.map((s) => ({ santa: s, giftee: best!.map.get(s)! })), projectPairs: best.score };
}
