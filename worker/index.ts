import { Hono } from "hono";
import { cryptoRng, type AppDeps, type AppEnv } from "./env";

export function makeApp(deps: Partial<AppDeps> = {}) {
  const app = new Hono<AppEnv>();
  app.use(async (c, next) => {
    c.set("deps", { googleFetch: fetch, now: () => new Date(), rng: cryptoRng, ...deps });
    await next();
  });
  app.get("/api/health", (c) => c.json({ ok: true }));
  return app;
}

// ponytail: cron handler body arrives with the reveal task
const scheduled: ExportedHandlerScheduledHandler<AppEnv["Bindings"]> = async () => {};

export default { fetch: makeApp().fetch, scheduled };
