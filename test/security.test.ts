import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { makeApp } from "../worker/index";
import { api, createUser } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };

describe("security headers and methods", () => {
  it("API and auth responses carry hardening headers", async () => {
    for (const path of ["/api/health", "/auth/google/start"]) {
      const h = (await makeApp().request(path, {}, env)).headers;
      expect([path, h.get("x-content-type-options"), h.get("x-frame-options")]).toEqual([path, "nosniff", "DENY"]);
    }
  });

  it("opening the giftee is POST only", async () => {
    const admin = await createUser("Admin");
    const g = (await api(admin, "POST", "/api/groups", { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" }, deps)).body;
    for (let i = 0; i < 4; i++) await api(await createUser(`M${i}`), "POST", `/api/join/${g.code}`, undefined, deps);
    await api(admin, "POST", `/api/groups/${g.id}/draw`, undefined, deps);
    expect((await api(admin, "GET", `/api/groups/${g.id}/giftee`, undefined, deps)).status).toBe(404);
    const r = await api(admin, "POST", `/api/groups/${g.id}/giftee`, undefined, deps);
    expect([r.status, typeof r.body.giftee.name]).toEqual([200, "string"]);
  });
});
