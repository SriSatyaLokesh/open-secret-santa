import type { Context } from "hono";

export const fail = (c: Context, status: number, code: string, message: string): Response =>
  c.json({ error: { code, message } }, status as any);

export const rateLimited = (c: Context): Response =>
  fail(c, 429, "rate_limited", "Too many tries. Wait a minute and try again.");
