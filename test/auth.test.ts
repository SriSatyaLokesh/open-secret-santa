import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { TERMS_SINCE } from "../worker/auth";
import { makeApp } from "../worker/index";
import { api, createUser } from "./helpers";

const b64 = (o: unknown) => btoa(JSON.stringify(o)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const claims = { aud: "test-client-id", iss: "https://accounts.google.com", email_verified: true, sub: "g-1", email: "a@example.com", name: "Ann" };
const jwt = (over: object = {}) => `${b64({ alg: "none" })}.${b64({ ...claims, ...over })}.sig`;
const google = (over: object = {}, status = 200) =>
  (async () => new Response(JSON.stringify({ id_token: jwt(over) }), { status })) as unknown as typeof fetch;

const call = (path: string, deps = {}, init: RequestInit = {}) => makeApp(deps).request(path, { redirect: "manual", ...init }, env);
const cookieOf = (res: Response, name: string) =>
  res.headers.getSetCookie().find((c) => c.startsWith(`${name}=`));

/** start → callback; returns the callback response. */
async function signIn(over: object = {}, next?: string, state?: string, status = 200, session?: string) {
  const start = await call("/auth/google/start" + (next ? `?next=${next}` : ""));
  const oauth = cookieOf(start, "ss_oauth")!.split(";")[0];
  const st = decodeURIComponent(oauth.slice("ss_oauth=".length)).split(".")[0];
  return call(`/auth/google/callback?code=c&state=${state ?? st}`, { googleFetch: google(over, status) }, { headers: { cookie: session ? `${oauth}; ${session}` : oauth } });
}

describe("google sign-in", () => {
  it("start redirects to Google with PKCE and sets ss_oauth", async () => {
    const res = await call("/auth/google/start");
    expect(res.status).toBe(302);
    const loc = new URL(res.headers.get("location")!);
    expect(loc.host).toBe("accounts.google.com");
    expect(loc.searchParams.get("code_challenge_method")).toBe("S256");
    expect(loc.searchParams.get("scope")).toBe("openid email profile");
    expect(loc.searchParams.get("redirect_uri")).toBe(`${env.APP_URL}/auth/google/callback`);
    const c = cookieOf(res, "ss_oauth")!;
    expect(c).toMatch(/Path=\/auth/i);
    expect(c).toMatch(/HttpOnly/i);
  });

  it("callback creates a user and session, and is idempotent per sub", async () => {
    const res = await signIn({ sub: "g-idem" });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/groups");
    const s = cookieOf(res, "ss_session")!;
    expect(s).toMatch(/HttpOnly/i);
    expect(s).toMatch(/Secure/i);
    expect(s).toMatch(/SameSite=Lax/i);
    expect(s).toMatch(/Max-Age=2592000/i);
    expect(cookieOf(res, "ss_oauth")).toMatch(/Max-Age=0/i);
    await signIn({ sub: "g-idem" });
    const n = await env.DB.prepare("SELECT COUNT(*) n FROM users WHERE google_sub = ?").bind("g-idem").first<{ n: number }>();
    expect(n!.n).toBe(1);
  });

  it("session cookie authenticates /api/me", async () => {
    const res = await signIn({ sub: "g-me" });
    const cookie = cookieOf(res, "ss_session")!.split(";")[0];
    const me = await api({ cookie }, "GET", "/api/me");
    expect(me.status).toBe(200);
    expect(me.body.email).toBe("a@example.com");
    expect(me.body.acceptedTermsAt).toBeNull();
  });

  it("rejects mismatched state and missing oauth cookie", async () => {
    const res = await signIn({}, undefined, "wrong");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/start?error=signin&next=%2Fgroups");
    expect(cookieOf(res, "ss_oauth")).toMatch(/Max-Age=0/);
    expect(cookieOf(res, "ss_session")).toBeUndefined();
    const none = await call("/auth/google/callback?code=c&state=x", { googleFetch: google() });
    expect(none.status).toBe(302);
    expect(none.headers.get("location")).toBe("/start?error=signin");
  });

  it("rejects bad aud, unverified email, bad iss and token endpoint failure", async () => {
    for (const [over, status] of [[{ aud: "other" }, 200], [{ email_verified: false }, 200], [{ iss: "https://evil.com" }, 200], [{}, 400]] as const) {
      const res = await signIn(over, "/join/ABC123", undefined, status);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe("/start?error=signin&next=%2Fjoin%2FABC123");
      expect(cookieOf(res, "ss_session")).toBeUndefined();
    }
  });

  it("keeps a safe next and drops open redirects", async () => {
    expect((await signIn({ sub: "g-n1" }, "/join/ABC123")).headers.get("location")).toBe("/join/ABC123");
    // Raw query strings: "%09" and "%0A" are decoded by the server before validation.
    for (const bad of ["//evil.com", "/%5Cevil.com", "https://evil.com", "/%09/evil.com", "/%0A/evil.com", "/%0D/evil.com", "/%7F/evil.com", "/%20/evil.com", "/a%09b"])
      expect((await signIn({ sub: "g-n2" }, bad)).headers.get("location"), bad).toBe("/groups");
  });

  it("logout deletes the session", async () => {
    const u = await createUser("Lo Gout");
    const res = await call("/auth/logout", {}, { method: "POST", headers: { cookie: u.cookie } });
    expect(res.status).toBe(200);
    expect((await api(u, "GET", "/api/me")).status).toBe(401);
  });

  const sessions = async (id: string) => (await env.DB.prepare("SELECT count(*) n FROM sessions WHERE user_id = ?").bind(id).first<{ n: number }>())!.n;
  const cookieFor = async (over: object, cookie?: string) => cookieOf(await signIn(over, undefined, undefined, 200, cookie), "ss_session")!.split(";")[0];

  it("sign out everywhere ends all of your sessions and nobody else's", async () => {
    const [one, two, other] = [await cookieFor({ sub: "g-all" }), await cookieFor({ sub: "g-all" }), await createUser("Other")];
    const res = await call("/auth/logout-all", {}, { method: "POST", headers: { cookie: one } });
    expect(res.status).toBe(200);
    expect(cookieOf(res, "ss_session")).toMatch(/Max-Age=0/i);
    for (const cookie of [one, two]) expect((await api({ cookie }, "GET", "/api/me")).status).toBe(401);
    expect((await api(other, "GET", "/api/me")).status).toBe(200);
    expect((await call("/auth/logout-all", {}, { method: "POST", headers: { cookie: one } })).status).toBe(401);
    expect((await call("/auth/logout-all", {}, { method: "POST" })).status).toBe(401);
  });

  it("signing in again replaces the session of this browser only", async () => {
    const first = await cookieFor({ sub: "g-again" });
    const elsewhere = await cookieFor({ sub: "g-again" });
    const { id } = (await api({ cookie: first }, "GET", "/api/me")).body;
    const second = await cookieFor({ sub: "g-again" }, first);
    expect(await sessions(id)).toBe(2);
    expect((await api({ cookie: first }, "GET", "/api/me")).status).toBe(401);
    for (const cookie of [second, elsewhere]) expect((await api({ cookie }, "GET", "/api/me")).status).toBe(200);
  });

  it("token fetch failures redirect to sign-in error and pass a timeout signal", async () => {
    let seenSignal: AbortSignal | undefined;
    const start = await call("/auth/google/start?next=%2Fjoin%2FABC123");
    const oauth = cookieOf(start, "ss_oauth")!.split(";")[0];
    const st = decodeURIComponent(oauth.slice("ss_oauth=".length)).split(".")[0];
    const res = await call(
      `/auth/google/callback?code=c&state=${st}`,
      {
        googleFetch: (async (_url: RequestInfo | URL, init?: RequestInit) => {
          seenSignal = init?.signal ?? undefined;
          throw new Error("network down");
        }) as unknown as typeof fetch,
      },
      { headers: { cookie: oauth } },
    );
    expect(seenSignal).toBeInstanceOf(AbortSignal);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/start?error=signin&next=%2Fjoin%2FABC123");
  });

  it("rate limits /auth/google/* by CF-Connecting-IP (falling back to unknown) and redirects to the sign-in error page", async () => {
    let seenKey: string | undefined;
    await makeApp().request("/auth/google/start", { redirect: "manual" }, {
      ...env,
      AUTH_RL: { limit: async ({ key }: { key: string }) => { seenKey = key; return { success: true }; } } as RateLimit,
    });
    expect(seenKey).toBe("unknown");

    const ip = { "cf-connecting-ip": "198.51.100.10" };
    for (let i = 0; i < 300; i++) {
      const r = await call("/auth/google/start", {}, { headers: ip });
      expect(r.status).toBe(302);
      expect(new URL(r.headers.get("location")!, "http://localhost").host).toBe("accounts.google.com");
    }
    const limited = await call("/auth/google/start?next=%2Fgroups", {}, { headers: ip });
    expect(limited.status).toBe(302);
    expect(limited.headers.get("location")).toBe("/start?error=signin&next=%2Fgroups");
    const limitedCb = await call("/auth/google/callback?code=c&state=s", {}, { headers: ip });
    expect(limitedCb.status).toBe(302);
    expect(limitedCb.headers.get("location")).toBe("/start?error=signin");
    const other = await call("/auth/google/start", {}, { headers: { "cf-connecting-ip": "198.51.100.11" } });
    expect(new URL(other.headers.get("location")!, "http://localhost").host).toBe("accounts.google.com");
  });
});

describe("gates", () => {
  it("health is public", async () => expect((await api(null, "GET", "/api/health")).status).toBe(200));

  it("/api/me needs a session; expired sessions are rejected", async () => {
    expect((await api(null, "GET", "/api/me")).status).toBe(401);
    const u = await createUser("Old Timer");
    await env.DB.prepare("UPDATE sessions SET expires_at = ? WHERE user_id = ?").bind(new Date(Date.now() - 1000).toISOString(), u.id).run();
    const r = await api(u, "GET", "/api/me");
    expect(r.status).toBe(401);
    expect(r.body.error.code).toBe("unauthenticated");
  });

  it("requires terms for other /api routes until accepted", async () => {
    const u = await createUser("No Terms", false);
    const before = await api(u, "GET", "/api/groups");
    expect(before.status).toBe(403);
    expect(before.body.error.code).toBe("terms_required");
    expect((await api(u, "POST", "/api/me/accept-terms")).body).toEqual({ ok: true });
    expect((await api(u, "GET", "/api/me")).body.acceptedTermsAt).not.toBeNull();
    // /api/groups lands in a later task: past the gate it is 404 for now.
    expect((await api(u, "GET", "/api/groups")).status).not.toBe(403);
  });

  it("asks again when the terms have changed since they were accepted", async () => {
    const u = await createUser("Old Terms");
    const accepted = (at: string) => env.DB.prepare("UPDATE users SET accepted_terms_at = ? WHERE id = ?").bind(at, u.id).run();
    await accepted(new Date(Date.parse(TERMS_SINCE) - 1).toISOString());
    expect((await api(u, "GET", "/api/me")).body.acceptedTermsAt).toBeNull();
    expect((await api(u, "GET", "/api/groups")).body.error.code).toBe("terms_required");
    const now = new Date(Date.parse(TERMS_SINCE) + 864e5);
    expect((await api(u, "POST", "/api/me/accept-terms", undefined, { now: () => now })).status).toBe(200);
    expect((await api(u, "GET", "/api/me")).body.acceptedTermsAt).toBe(now.toISOString());
    expect((await api(u, "GET", "/api/groups")).status).toBe(200);
    await accepted(TERMS_SINCE);
    expect((await api(u, "GET", "/api/groups")).status).toBe(200);
  });
});
