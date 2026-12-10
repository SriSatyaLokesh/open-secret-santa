import { Hono } from "hono";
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
import { fail } from "./http";
import { requireGroupAccess } from "./rbac";

export function makeApp(deps: Partial<AppDeps> = {}) {
  const app = new Hono<AppEnv>();
  app.use(async (c, next) => {
    c.set("deps", { googleFetch: fetch.bind(globalThis), now: () => new Date(), rng: cryptoRng, ...deps });
    await next();
  });
  app.use("/api/*", secureHeaders({ xFrameOptions: "DENY" }));
  app.use("/auth/*", secureHeaders({ xFrameOptions: "DENY" }));
  // Signed-out visitors get the marketing page; anyone signed in, or carrying ?next/?error, gets the app (its sign-in lives at /start).
  app.get("/", (c) => c.env.ASSETS.fetch(new URL(getCookie(c, "ss_session") || new URL(c.req.url).search ? "/start" : "/landing/", c.req.url)));
  app.get("/api/health", (c) => c.json({ ok: true }));
  app.route("/", auth);
  // Everything under /api needs a session; routes registered below this line also need accepted terms.
  app.use("/api/*", requireUser);
  // Per user, so one account cannot flood the database; joins have their own, tighter budget.
  app.use("/api/*", async (c, next) => {
    if (["GET", "HEAD"].includes(c.req.method) || c.req.path.startsWith("/api/join/")) return next();
    return (await c.env.WRITE_RL.limit({ key: c.var.user.id })).success ? next() : fail(c, 429, "rate_limited", "Too many tries. Wait a minute and try again.");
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
