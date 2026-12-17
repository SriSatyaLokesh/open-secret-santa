import { env } from "cloudflare:workers";
import { makeApp } from "../worker/index";
import type { AppDeps, User } from "../worker/env";

const hex = (b: ArrayBuffer | Uint8Array) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");

/** A fresh session cookie for an existing user. */
async function sessionFor(userId: string): Promise<string> {
  const token = hex(crypto.getRandomValues(new Uint8Array(32)));
  const sessionId = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token)));
  await env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)").bind(sessionId, userId, new Date(Date.now() + 30 * 864e5).toISOString()).run();
  return `ss_session=${token}`;
}

export async function createUser(name: string, acceptTerms = true): Promise<User & { cookie: string }> {
  const id = crypto.randomUUID();
  const email = `${name.toLowerCase().replace(/\s+/g, ".")}@example.com`;
  const now = new Date().toISOString();
  await env.DB.prepare("INSERT INTO users (id, google_sub, email, name, accepted_terms_at, created_at) VALUES (?, ?, ?, ?, ?, ?)")
    .bind(id, `sub-${id}`, email, name, acceptTerms ? now : null, now).run();
  return { id, email, name, acceptedTermsAt: acceptTerms ? now : null, cookie: await sessionFor(id) };
}

/** Ask to join with `code`; if the request is pending, the group's first admin approves it. Returns the last response. */
export async function join(user: { id: string; cookie: string }, code: string, deps?: Partial<AppDeps>, country = "IN") {
  const r = await api(user, "POST", `/api/join/${code}`, { country }, deps);
  if (r.status !== 202) return r;
  const g = (await env.DB.prepare("SELECT m.group_id gid, m.user_id admin FROM groups g JOIN group_members m ON m.group_id = g.id AND m.role = 'admin' WHERE g.code = ? ORDER BY m.joined_at LIMIT 1")
    .bind(code.toUpperCase()).first<{ gid: string; admin: string }>())!;
  return api({ cookie: await sessionFor(g.admin) }, "POST", `/api/groups/${g.gid}/join-requests/${user.id}/approve`, undefined, deps);
}

/** Adds an address and phone for everyone in `gid` who has none, so a remote group can draw. */
export const addAddresses = (gid: string) =>
  env.DB.prepare(
    "INSERT INTO member_cards (group_id, user_id, address, phone) SELECT group_id, user_id, 'Home', '9876543210' FROM group_members WHERE group_id = ? " +
    "ON CONFLICT DO UPDATE SET address = CASE WHEN trim(coalesce(address, '')) = '' THEN 'Home' ELSE address END, phone = CASE WHEN trim(coalesce(phone, '')) = '' THEN '9876543210' ELSE phone END",
  ).bind(gid).run();

/** One request. Where a test doesn't say otherwise, people are in India: an ask to join without a body, and the admin of a new group. */
export async function api(
  user: { cookie: string } | null, method: string, path: string, body?: unknown, deps?: Partial<AppDeps>,
): Promise<{ status: number; body: any }> {
  if (body === undefined && method === "POST" && path.startsWith("/api/join/")) body = { country: "IN" };
  const headers: Record<string, string> = {};
  if (user) headers.cookie = user.cookie;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await makeApp(deps).request(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) }, env);
  const text = await res.text();
  const json = text ? JSON.parse(text) : null;
  if (method === "POST" && path === "/api/groups" && res.ok) await env.DB.prepare("UPDATE group_members SET country = 'IN' WHERE group_id = ?").bind(json.id).run();
  return { status: res.status, body: json };
}
