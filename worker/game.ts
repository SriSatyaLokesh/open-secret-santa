export const guessCap = (c: number): number => Math.max(1, Math.min(10, Math.floor(c / 2)));

// Lowercase TLD only, so a missing space after a full stop ("gift.In love") is not mistaken for a link.
const BARE_DOMAIN = /\b[A-Za-z0-9-]+\.(com|in|net|org|io|co|me|ly|gl|app|dev|xyz|shop|be|to|ai|store|link|site|info)\b/;

export function bodyAllowed(body: string): boolean {
  const t = body.trim();
  return t.length >= 1 && t.length <= 280 && !/https?:\/\/|www\./i.test(t) && !BARE_DOMAIN.test(t);
}
