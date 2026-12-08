import { Hono, type Context } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { createMiddleware } from "hono/factory";
import type { AppEnv } from "./env";
import { fail } from "./http";

const hex = (b: Uint8Array) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
const randHex = () => hex(crypto.getRandomValues(new Uint8Array(32)));
const sha256 = async (s: string) => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));
const b64url = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const fromB64url = (s: string) => Uint8Array.from(atob(s.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
// Same-origin path only: no "//" or "/\" prefix, no control chars, space or DEL (browsers strip tabs/newlines, so "/<TAB>/x" would become "//x").
const safeNext = (n?: string) => (n && /^\/(?![\/\\])[^\x00-\x20\x7f\\]*$/.test(n) ? n : "/groups");

const SESSION_MS = 30 * 864e5;
/** Failed sign-in: back to the landing page's error state, keeping a next only if it was valid. */
const signinFailed = (c: Context, next?: string) =>
  c.redirect(`/?error=signin${next && safeNext(next) === next ? `&next=${encodeURIComponent(next)}` : ""}`);
const cookieBase = { httpOnly: true, secure: true, sameSite: "Lax" } as const;

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const token = getCookie(c, "ss_session");
  const row = token
    ? await c.env.DB.prepare(
        "SELECT u.id, u.email, u.name, u.accepted_terms_at a FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?",
      ).bind(hex(await sha256(token)), c.var.deps.now().toISOString()).first<{ id: string; email: string; name: string; a: string | null }>()
    : null;
  if (!row) return fail(c, 401, "unauthenticated", "Sign in required");
  c.set("user", { id: row.id, email: row.email, name: row.name, acceptedTermsAt: row.a });
  await next();
});

export const requireTerms = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.var.user.acceptedTermsAt) return fail(c, 403, "terms_required", "Accept the terms first");
  await next();
});

export const auth = new Hono<AppEnv>();

/**
 * Local-only sign-in that skips Google. Needs BOTH the DEV_LOGIN=1 var (passed only by `npm run dev`,
 * never in wrangler.jsonc) and a loopback host, so it can't switch on in production.
 */
const devLogin = (c: Context<AppEnv>) =>
  c.env.DEV_LOGIN === "1" && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(c.req.url).hostname);
const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

auth.get("/auth/dev", async (c) => {
  if (!devLogin(c)) return c.notFound();
  const email = (c.req.query("email") ?? "").trim().toLowerCase();
  const next = safeNext(c.req.query("next"));
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
    return c.html(`<!doctype html><title>Local sign-in</title><form action="/auth/dev">
<h1>Local sign-in (dev only)</h1><p>Uses an existing user with this email, or creates one.</p>
<label>Email <input name="email" type="email" required autofocus value="demo1@example.test"></label>
<label>Name <input name="name" placeholder="optional"></label>
<input type="hidden" name="next" value="${esc(next)}"><button>Sign in</button></form>`);
  }
  const now = c.var.deps.now();
  const user = (await c.env.DB.prepare("SELECT id FROM users WHERE email = ? ORDER BY created_at LIMIT 1").bind(email).first<{ id: string }>())
    ?? await c.env.DB.prepare("INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id")
      .bind(crypto.randomUUID(), `dev:${email}`, email, c.req.query("name")?.trim() || email.split("@")[0], now.toISOString()).first<{ id: string }>();
  const token = randHex();
  await c.env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(hex(await sha256(token)), user!.id, new Date(now.getTime() + SESSION_MS).toISOString()).run();
  // Plain http on localhost: a Secure cookie is dropped by some browsers (Safari), leaving you signed out.
  setCookie(c, "ss_session", token, { ...cookieBase, secure: new URL(c.req.url).protocol === "https:", path: "/", maxAge: SESSION_MS / 1000 });
  return c.redirect(next);
});

auth.get("/auth/google/start", async (c) => {
  if (devLogin(c)) return c.redirect(`/auth/dev?next=${encodeURIComponent(safeNext(c.req.query("next")))}`);
  const state = randHex();
  const verifier = randHex();
  setCookie(c, "ss_oauth", `${state}.${verifier}.${safeNext(c.req.query("next"))}`, { ...cookieBase, path: "/auth", maxAge: 600 });
  const q = new URLSearchParams({
    response_type: "code",
    client_id: c.env.GOOGLE_CLIENT_ID,
    redirect_uri: `${c.env.APP_URL}/auth/google/callback`,
    scope: "openid email profile",
    state,
    code_challenge: b64url(await sha256(verifier)),
    code_challenge_method: "S256",
  });
  return c.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${q}`);
});

auth.get("/auth/google/callback", async (c) => {
  const [, state, verifier, next] = /^([^.]*)\.([^.]*)\.(.*)$/s.exec(getCookie(c, "ss_oauth") ?? "") ?? [];
  deleteCookie(c, "ss_oauth", { path: "/auth" });
  if (!state || !verifier || state !== c.req.query("state")) return signinFailed(c, next);

  const res = await c.var.deps.googleFetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code: c.req.query("code") ?? "",
      redirect_uri: `${c.env.APP_URL}/auth/google/callback`,
      code_verifier: verifier,
      client_id: c.env.GOOGLE_CLIENT_ID,
      client_secret: c.env.GOOGLE_CLIENT_SECRET,
    }),
  });
  let claims: any;
  try {
    if (!res.ok) throw 0;
    // Not signature-checked: it comes straight from Google's token endpoint over TLS.
    claims = JSON.parse(new TextDecoder().decode(fromB64url(((await res.json()) as any).id_token.split(".")[1])));
  } catch {
    return signinFailed(c, next);
  }
  if (claims.aud !== c.env.GOOGLE_CLIENT_ID || !["https://accounts.google.com", "accounts.google.com"].includes(claims.iss)
    || claims.email_verified !== true || !claims.sub || !claims.email)
    return signinFailed(c, next);

  const now = c.var.deps.now();
  const user = await c.env.DB.prepare(
    "INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?) " +
      "ON CONFLICT(google_sub) DO UPDATE SET email = excluded.email, name = excluded.name RETURNING id",
  ).bind(crypto.randomUUID(), claims.sub, claims.email, claims.name ?? claims.email, now.toISOString()).first<{ id: string }>();
  const token = randHex();
  await c.env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")
    .bind(hex(await sha256(token)), user!.id, new Date(now.getTime() + SESSION_MS).toISOString()).run();
  setCookie(c, "ss_session", token, { ...cookieBase, path: "/", maxAge: SESSION_MS / 1000 });
  return c.redirect(safeNext(next));
});

auth.post("/auth/logout", async (c) => {
  const token = getCookie(c, "ss_session");
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(hex(await sha256(token))).run();
  deleteCookie(c, "ss_session", { path: "/" });
  return c.json({ ok: true });
});
