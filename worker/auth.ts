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
/** When the terms last changed. Anyone who accepted before this is asked again. */
export const TERMS_SINCE = "2026-12-17T00:00:00.000Z";
/** Starts a session for `userId` and ends the one this browser had; returns the cookie's token. */
const startSession = async (c: Context<AppEnv>, userId: string) => {
  const token = randHex();
  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(hex(await sha256(getCookie(c, "ss_session") ?? ""))),
    c.env.DB.prepare("INSERT INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)")
      .bind(hex(await sha256(token)), userId, new Date(c.var.deps.now().getTime() + SESSION_MS).toISOString()),
  ]);
  return token;
};
/** Failed sign-in: back to the landing page's error state, keeping a next only if it was valid. */
const signinFailed = (c: Context, next?: string) =>
  c.redirect(`/start?error=signin${next && safeNext(next) === next ? `&next=${encodeURIComponent(next)}` : ""}`);
const cookieBase = { httpOnly: true, secure: true, sameSite: "Lax" } as const;

export const requireUser = createMiddleware<AppEnv>(async (c, next) => {
  const token = getCookie(c, "ss_session");
  const row = token
    ? await c.env.DB.prepare(
        "SELECT u.id, u.email, u.name, u.accepted_terms_at a FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.id = ? AND s.expires_at > ?",
      ).bind(hex(await sha256(token)), c.var.deps.now().toISOString()).first<{ id: string; email: string; name: string; a: string | null }>()
    : null;
  if (!row) return fail(c, 401, "unauthenticated", "Sign in required");
  c.set("user", { id: row.id, email: row.email, name: row.name, acceptedTermsAt: row.a && row.a >= TERMS_SINCE ? row.a : null });
  await next();
});

export const requireTerms = createMiddleware<AppEnv>(async (c, next) => {
  if (!c.var.user.acceptedTermsAt) return fail(c, 403, "terms_required", "Accept the terms first");
  await next();
});

export const auth = new Hono<AppEnv>();

auth.use("/auth/google/*", async (c, next) => {
  const ip = c.req.header("cf-connecting-ip")?.trim() || "unknown";
  return (await c.env.AUTH_RL.limit({ key: ip })).success ? next() : signinFailed(c, c.req.query("next"));
});

/**
 * Local-only sign-in that skips Google. Needs BOTH the DEV_LOGIN=1 var (passed only by `npm run dev`,
 * never in wrangler.jsonc) and a loopback host, so it can't switch on in production.
 */
const devLogin = (c: Context<AppEnv>) =>
  c.env.DEV_LOGIN === "1" && ["localhost", "127.0.0.1", "[::1]"].includes(new URL(c.req.url).hostname);

// POST, so a link or an <img> can't sign a browser in.
auth.post("/auth/dev", async (c) => {
  if (!devLogin(c)) return c.notFound();
  const form = await c.req.parseBody();
  const field = (k: string) => (typeof form[k] === "string" ? (form[k] as string) : undefined);
  const email = (field("email") ?? "").trim().toLowerCase();
  const next = safeNext(field("next"));
  if (!/^[^\s@]+@[^\s@]+$/.test(email)) {
    // The form itself is a page of the web app, so it looks like the rest of it.
    return c.redirect(`/dev-sign-in?next=${encodeURIComponent(next)}${email ? "&error=email" : ""}`);
  }
  const now = c.var.deps.now();
  const user = (await c.env.DB.prepare("SELECT id FROM users WHERE email = ? ORDER BY created_at LIMIT 1").bind(email).first<{ id: string }>())
    ?? await c.env.DB.prepare("INSERT INTO users (id, google_sub, email, name, created_at) VALUES (?, ?, ?, ?, ?) RETURNING id")
      .bind(crypto.randomUUID(), `dev:${email}`, email, field("name")?.trim() || email.split("@")[0], now.toISOString()).first<{ id: string }>();
  const token = await startSession(c, user!.id);
  // Plain http on localhost: a Secure cookie is dropped by some browsers (Safari), leaving you signed out.
  setCookie(c, "ss_session", token, { ...cookieBase, secure: new URL(c.req.url).protocol === "https:", path: "/", maxAge: SESSION_MS / 1000 });
  return c.redirect(next);
});

auth.get("/auth/google/start", async (c) => {
  if (devLogin(c)) return c.redirect(`/dev-sign-in?next=${encodeURIComponent(safeNext(c.req.query("next")))}`);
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

  let claims: any;
  try {
    const res = await c.var.deps.googleFetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      signal: AbortSignal.timeout(10000),
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: c.req.query("code") ?? "",
        redirect_uri: `${c.env.APP_URL}/auth/google/callback`,
        code_verifier: verifier,
        client_id: c.env.GOOGLE_CLIENT_ID,
        client_secret: c.env.GOOGLE_CLIENT_SECRET,
      }),
    });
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
  const token = await startSession(c, user!.id);
  setCookie(c, "ss_session", token, { ...cookieBase, path: "/", maxAge: SESSION_MS / 1000 });
  return c.redirect(safeNext(next));
});

auth.post("/auth/logout", async (c) => {
  const token = getCookie(c, "ss_session");
  if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE id = ?").bind(hex(await sha256(token))).run();
  deleteCookie(c, "ss_session", { path: "/" });
  return c.json({ ok: true });
});

auth.post("/auth/logout-all", requireUser, async (c) => {
  await c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(c.var.user.id).run();
  deleteCookie(c, "ss_session", { path: "/" });
  return c.json({ ok: true });
});
