import { env } from "cloudflare:workers";
import { makeApp } from "../worker/index";
import type { AppDeps, User } from "../worker/env";

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

export async function createUser(name: string, acceptTerms = true): Promise<User & { cookie: string }> {
  const id = crypto.randomUUID();
  const email = `${name.toLowerCase().replace(/\s+/g, ".")}@example.com`;
  const now = new Date();
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const sessionId = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  await env.DB.batch([
    env.DB.prepare("INSERT INTO users (id, google_sub, email, name, accepted_terms_at, created_at) VALUES (?, ?, ?, ?, ?, ?)")
      .bind(id, `sub-${id}`, email, name, acceptTerms ? now.toISOString() : null, now.toISOString()),
    env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")
      .bind(sessionId, id, new Date(now.getTime() + 30 * 864e5).toISOString()),
  ]);
  return { id, email, name, acceptedTermsAt: acceptTerms ? now.toISOString() : null, cookie: `ss_session=${token}` };
}

export async function api(
  user: { cookie: string } | null, method: string, path: string, body?: unknown, deps?: Partial<AppDeps>,
): Promise<{ status: number; body: any }> {
  const headers: Record<string, string> = {};
  if (user) headers.cookie = user.cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await makeApp(deps).request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, env);
  const text = await res.text();
  return { status: res.status, body: text ? JSON.parse(text) : null };
}
