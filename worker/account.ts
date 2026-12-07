import { Hono } from "hono";
import type { AppEnv } from "./env";

export const account = new Hono<AppEnv>();

account.get("/api/me", (c) => c.json(c.var.user));

account.post("/api/me/accept-terms", async (c) => {
  await c.env.DB.prepare("UPDATE users SET accepted_terms_at = COALESCE(accepted_terms_at, ?) WHERE id = ?")
    .bind(c.var.deps.now().toISOString(), c.var.user.id).run();
  return c.json({ ok: true });
});
