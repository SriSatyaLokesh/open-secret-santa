export type Person = { id: string; name: string };
export type Pair = { santa: Person; giftee: Person; guesses?: number | null };

export const EMOJIS: readonly string[] = [
  "🎅", "🤶", "🎄", "🎁", "⛄", "❄️", "🦌", "🔔", "🕯️", "🧦",
  "🎉", "🎊", "🎈", "🎀", "✨", "🌟", "💫", "🎇", "🎆", "🥳",
  "🍪", "🍩", "🧁", "🍰", "🍫", "🍬", "🍭", "🍮", "🍯", "🥐",
  "☕", "🍵", "🥛", "🍕", "🌮", "🍿", "🥨", "🧀", "🍎", "🍊",
  "🦊", "🐻", "🐼", "🐨", "🦁", "🐯", "🐸", "🐧", "🦉", "🦄",
  "🐝", "🦋", "🐢", "🐙", "🐳", "🐬", "🦩", "🦚", "🦔", "🐇",
  "🌈", "☀️", "🌙", "⭐", "🌸", "🌻", "🍀", "🍁", "🍄", "🌵",
  "🎨", "🎭", "🎪", "🎯", "🎲", "🧩", "🎸", "🎺", "🥁", "🎹",
  "🧣", "🧤", "👑", "💎", "🔮", "🚀", "🛸", "⛵", "🚲", "🧭",
  "😄", "🤩", "😎", "🤓", "🫶", "💛", "💚", "💙", "💜", "🧡",
];

/** Assigns one shuffled emoji per unique person ID across all Santa and giftee roles. */
export function assignEmojis(pairs: Pair[], rng: () => number = Math.random): Map<string, string> {
  const pool = [...EMOJIS];
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  const map = new Map<string, string>();
  for (const { santa, giftee } of pairs) {
    for (const person of [santa, giftee]) {
      if (!map.has(person.id)) {
        map.set(person.id, pool[map.size % pool.length]);
      }
    }
  }
  return map;
}

/** Returns a copy of pairs sorted alphabetically by giftee name, breaking ties by giftee ID. */
export function sortRevealPairs(pairs: Pair[]): Pair[] {
  return [...pairs].sort(
    (a, b) => a.giftee.name.localeCompare(b.giftee.name) || a.giftee.id.localeCompare(b.giftee.id),
  );
}
