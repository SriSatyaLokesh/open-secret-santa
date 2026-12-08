export const guessCap = (c: number): number => Math.max(1, Math.min(10, Math.floor(c / 2)));

export function bodyAllowed(body: string): boolean {
  const t = body.trim();
  return t.length >= 1 && t.length <= 280 && !/https?:\/\/|www\.|\b[a-z0-9-]+\.(com|in|net|org|io|co|me|ly|gl|app|dev|xyz|shop)\b/i.test(t);
}
