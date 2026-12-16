export type Rng = () => number;
export interface DrawInput { participants: string[]; projects: Record<string, string[]>; neverPair: Array<[string, string]>; teams?: Record<string, string> }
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

/** Who counts as close to a user: [same project and team, same project, same team]; each leaves out the user and is empty under 5 people. */
export function circles(userId: string, input: DrawInput): [Set<string>, Set<string>, Set<string>] {
  const teamOf = (u: string) => input.teams?.[u]?.toLowerCase();
  const mine = teamOf(userId);
  const inTeam = new Set(mine ? input.participants.filter((u) => teamOf(u) === mine) : []);
  const [both, project] = [new Set<string>(), new Set<string>()];
  for (const m of countedProjects(input)) {
    if (!m.includes(userId)) continue;
    m.forEach((u) => project.add(u));
    const overlap = m.filter((u) => inTeam.has(u));
    if (overlap.length >= 5) overlap.forEach((u) => both.add(u));
  }
  if (inTeam.size < 5) inTeam.clear();
  for (const set of [both, project, inTeam]) set.delete(userId);
  return [both, project, inTeam];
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
  const near = new Map(participants.map((u) => [u, circles(u, input)]));
  const rank = (s: string, g: string) => { const [b, p, t] = near.get(s)!; return b.has(g) ? 0 : p.has(g) ? 1 : t.has(g) ? 2 : 3; };
  const hoped = participants.map((u) => { const r = near.get(u)!.findIndex((c) => c.size); return r < 0 ? 3 : r; }); // best rank each santa could get
  let best: { map: Map<string, string>; counts: number[] } | null = null;
  let steps = 0;

  for (let attempt = 0; attempt < budget.attempts && steps <= budget.maxSteps; attempt++) {
    const order = shuffle(participants, rng).sort((a, b) => allowed(a) - allowed(b)); // most-constrained santa first (stable, so ties stay shuffled)
    const assigned = new Map<string, string>();
    const taken = new Set<string>();

    const dfs = (i: number): boolean => {
      if (i === n) return true;
      const santa = order[i];
      const ok = participants.filter(
        (g) => !taken.has(g) && g !== santa && !never.get(santa)!.has(g) && assigned.get(g) !== santa,
      );
      // scarce giftees first, then closest circle first; each group drawn lazily (Fisher-Yates on demand) so rng is only spent on candidates tried
      const groups = [ok.filter(scarce), ...[0, 1, 2, 3].map((r) => ok.filter((g) => !scarce(g) && rank(santa, g) === r))];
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
      const ranks = participants.map((s) => rank(s, assigned.get(s)!));
      const counts = [0, 1, 2].map((r) => ranks.filter((x) => x === r).length);
      const d = best ? counts.findIndex((c, k) => c !== best!.counts[k]) : 0; // first differing rank decides
      if (!best || (d >= 0 && counts[d] > best.counts[d])) best = { map: assigned, counts };
      if (ranks.every((r, i) => r === hoped[i])) break;
    }
  }

  // team preferences can use up the step budget on a draw that exists; retry with projects only
  if (!best) return input.teams ? draw({ ...input, teams: undefined }, rng, budget) : { ok: false, reason: "impossible" };
  return { ok: true, pairs: participants.map((s) => ({ santa: s, giftee: best!.map.get(s)! })), projectPairs: best.counts[0] + best.counts[1] };
}
