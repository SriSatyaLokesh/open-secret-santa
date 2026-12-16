export type Person = { id: string; name: string };
/** `guesses`: how many the giftee needed, or null if they never found their Santa. Left out when results aren't shown. */
export type Pair = { santa: Person; giftee: Person; guesses?: number | null };
/** `links[i]` goes from `people[i]` to the next person. In a closed chain the last one goes back to the first. */
export type Chain = { people: Person[]; links: Pair[]; closed: boolean };

/** The draw makes closed loops. A row missing after someone left can break one into an open chain. Largest first. */
export function chains(pairs: Pair[]): Chain[] {
  const bySanta = new Map(pairs.map((p) => [p.santa.id, p]));
  const giftees = new Set(pairs.map((p) => p.giftee.id));
  const out: Chain[] = [];
  // Start from people nobody gave to, so an open chain is never entered halfway.
  for (const { santa } of [...pairs.filter((p) => !giftees.has(p.santa.id)), ...pairs]) {
    const links: Pair[] = [];
    for (let p = bySanta.get(santa.id); p; p = bySanta.get(p.giftee.id)) {
      links.push(p);
      bySanta.delete(p.santa.id); // each pair is used once, so this ends
    }
    if (!links.length) continue;
    const last = links[links.length - 1].giftee, closed = last.id === santa.id;
    out.push({ people: [...links.map((l) => l.santa), ...(closed ? [] : [last])], links, closed });
  }
  return out.sort((a, b) => b.people.length - a.people.length);
}
