import { describe, expect, it } from "vitest";
import { env } from "cloudflare:workers";
import { makeApp } from "../worker/index";
// @ts-expect-error vite ?raw import
import headersFile from "../web/public/_headers?raw";
import { api, createUser, join } from "./helpers";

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
    for (let i = 0; i < 4; i++) await join(await createUser(`M${i}`), g.code, deps);
    await api(admin, "POST", `/api/groups/${g.id}/draw`, undefined, deps);
    expect((await api(admin, "GET", `/api/groups/${g.id}/giftee`, undefined, deps)).status).toBe(404);
    const r = await api(admin, "POST", `/api/groups/${g.id}/giftee`, undefined, deps);
    expect([r.status, typeof r.body.giftee.name]).toEqual([200, "string"]);
  });

  it("API and auth responses are never cached", async () => {
    const u = await createUser("C");
    for (const [path, init] of [["/api/health", {}], ["/api/me", { headers: { cookie: u.cookie } }], ["/api/nope", {}], ["/auth/google/start", {}]] as const)
      expect([path, (await makeApp().request(path, init, env)).headers.get("cache-control")]).toEqual([path, "private, no-store"]);
  });

  it("the front door gets the same security headers as the static pages, plus HSTS", async () => {
    const assets = { fetch: async () => new Response("page") } as unknown as Fetcher;
    const h = (await makeApp().request("/", {}, { ...env, ASSETS: assets })).headers;
    const csp = /Content-Security-Policy: (.*)/.exec(headersFile)![1].trim();
    expect(h.get("content-security-policy")).toBe(csp);
    expect([h.get("x-content-type-options"), h.get("x-frame-options"), h.get("referrer-policy")]).toEqual(["nosniff", "DENY", "strict-origin-when-cross-origin"]);
    expect(h.get("strict-transport-security")).toMatch(/max-age=\d+/);
    expect(headersFile).toMatch(/Strict-Transport-Security: max-age=\d+/);
  });

  it("cross-site writes are refused; same-origin ones pass", async () => {
    const u = await createUser("X");
    const post = (headers: Record<string, string>, path = "/api/groups") =>
      makeApp().request(`http://localhost${path}`, { method: "POST", headers: { cookie: u.cookie, "content-type": "application/json", ...headers }, body: "{}" }, env);
    expect((await post({ origin: "https://evil.example" })).status).toBe(403);
    expect((await post({ "sec-fetch-site": "cross-site" })).status).toBe(403);
    expect((await post({ origin: "https://evil.example" }, "/auth/logout")).status).toBe(403);
    expect((await post({ origin: "http://localhost", "sec-fetch-site": "same-origin" })).status).toBe(400); // past the check: name is missing
    expect((await post({})).status).toBe(400);
  });

  it("request bodies over 64 KiB are refused", async () => {
    const u = await createUser("Big");
    const r = await api(u, "POST", "/api/groups", { name: "x".repeat(70 * 1024) });
    expect([r.status, r.body.error.code]).toEqual([413, "too_large"]);
  });
});
