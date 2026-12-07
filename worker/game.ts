export const guessCap = (c: number): number => Math.max(1, Math.min(10, Math.floor(c / 2)));

export function bodyAllowed(body: string): boolean {
  const t = body.trim();
  return t.length >= 1 && t.length <= 280 && !/https?:\/\/|www\./i.test(t);
}
