import { Hono, type Context, type Next } from "hono";
import { bodyLimit } from "hono/body-limit";
import { getCookie } from "hono/cookie";
import { secureHeaders } from "hono/secure-headers";
import { account } from "./account";
import { runCron } from "./cron";
import { auth, requireTerms, requireUser } from "./auth";
import { cryptoRng, type AppDeps, type AppEnv } from "./env";
import { drawRoutes } from "./drawRoutes";
import { gifts } from "./gifts";
import { groups } from "./groups";
import { poll } from "./poll";
import { thread } from "./thread";
import { fail, rateLimited } from "./http";
import { requireGroupAccess } from "./rbac";

// web/public/_headers gives these to static pages; "/" is served through the Worker, so it sets them itself (a test keeps the CSP in step).
const PAGE_HEADERS = {
  "Content-Security-Policy": "default-src 'self'; script-src 'self' 'sha256-WiTl0O9Sjab5QokGEC3c2r6FZNesPoayoAPxhRKATso='; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
  "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
  "Cross-Origin-Opener-Policy": "same-origin",
};

/** Writes from another site are refused: a foreign Origin or Sec-Fetch-Site: cross-site. SameSite=Lax cookies already stop most; this stops the rest. */
const sameOrigin = async (c: Context, next: Next) => {
  if (["GET", "HEAD", "OPTIONS"].includes(c.req.method)) return next();
  const origin = c.req.header("origin");
  if (c.req.header("sec-fetch-site") === "cross-site" || (origin && origin !== new URL(c.req.url).origin)) return fail(c, 403, "cross_site", "Cross-site requests are not allowed");
  return next();
};
const noStore = async (c: Context, next: Next) => {
  await next();
  c.res.headers.set("Cache-Control", "private, no-store");
};

export function makeApp(deps: Partial<AppDeps> = {}) {
  const app = new Hono<AppEnv>();
  app.use(async (c, next) => {
    c.set("deps", { googleFetch: fetch.bind(globalThis), now: () => new Date(), rng: cryptoRng, ...deps });
    await next();
  });
  for (const p of ["/api/*", "/auth/*"]) app.use(p, noStore, secureHeaders({ xFrameOptions: "DENY", strictTransportSecurity: "max-age=31536000; includeSubDomains" }), sameOrigin);
  app.use("/api/*", bodyLimit({ maxSize: 64 * 1024, onError: (c) => fail(c, 413, "too_large", "That request is too large") }));
  // Signed-out visitors get the marketing page; anyone signed in, or carrying ?next/?error, gets the app (its sign-in lives at /start).
  app.get("/", async (c) => {
    const page = await c.env.ASSETS.fetch(new URL(getCookie(c, "ss_session") || new URL(c.req.url).search ? "/start" : "/landing/", c.req.url));
    const res = new Response(page.body, page);
    for (const [k, v] of Object.entries(PAGE_HEADERS)) res.headers.set(k, v);
    return res;
  });
  app.get("/api/health", (c) => c.json({ ok: true }));
  app.route("/", auth);
  // Everything under /api needs a session; routes registered below this line also need accepted terms.
  app.use("/api/*", requireUser);
  // Per user, so one account cannot flood the database; joins have their own, tighter budget.
  app.use("/api/*", async (c, next) => {
    const rl = ["GET", "HEAD"].includes(c.req.method) ? c.env.READ_RL : c.req.path.startsWith("/api/join/") ? null : c.env.WRITE_RL;
    return !rl || (await rl.limit({ key: c.var.user.id })).success ? next() : rateLimited(c);
  });
  app.route("/", account);
  app.use("/api/*", requireTerms);
  app.use("/api/groups/:id", requireGroupAccess);
  app.use("/api/groups/:id/*", requireGroupAccess);
  app.route("/", groups);
  app.route("/", drawRoutes);
  app.route("/", gifts);
  app.route("/", thread);
  app.route("/", poll);
  app.onError((err, c) => (console.error(err), fail(c, 500, "internal", "Something went wrong")));
  app.notFound((c) => fail(c, 404, "not_found", "Not found"));
  return app;
}

const scheduled: ExportedHandlerScheduledHandler<AppEnv["Bindings"]> = (event, env, ctx) => {
  ctx.waitUntil(runCron(env, new Date(event.scheduledTime)));
};

export default { fetch: makeApp().fetch, scheduled };
