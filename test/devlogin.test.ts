import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { makeApp } from "../worker/index";
import { createUser } from "./helpers";

const call = (url: string, vars: Record<string, string> = {}) =>
  makeApp().request(url, { redirect: "manual" }, { ...env, ...vars });

describe("local dev sign-in", () => {
  it("is off without DEV_LOGIN", async () => {
    expect((await call("http://localhost/auth/dev?email=x@example.com")).status).toBe(404);
    expect(new URL((await call("http://localhost/auth/google/start")).headers.get("location")!).host).toBe("accounts.google.com");
  });

  it("is off on a non-loopback host even with DEV_LOGIN", async () => {
    const on = { DEV_LOGIN: "1" };
    expect((await call("https://secret-santa.example.com/auth/dev?email=x@example.com", on)).status).toBe(404);
    expect(new URL((await call("https://secret-santa.example.com/auth/google/start", on)).headers.get("location")!).host).toBe("accounts.google.com");
  });

  it("signs in as an existing user by email on localhost", async () => {
    const u = await createUser("Dev Person");
    const on = { DEV_LOGIN: "1" };
    expect((await call("http://localhost/auth/google/start?next=/groups/x", on)).headers.get("location")).toBe("/auth/dev?next=%2Fgroups%2Fx");
    const res = await call(`http://localhost/auth/dev?email=${u.email}&next=//evil.com`, on);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/groups");
    const set = res.headers.getSetCookie().find((c) => c.startsWith("ss_session="))!;
    expect(set).not.toMatch(/;\s*Secure/i);
    const token = set.split(";")[0];
    const me = await makeApp().request("http://localhost/api/me", { headers: { cookie: token } }, env);
    expect(((await me.json()) as any).id).toBe(u.id);
  });

  it("shows the form, escaping next, when no email is given", async () => {
    const html = await (await call('http://localhost/auth/dev?next=/a"b', { DEV_LOGIN: "1" })).text();
    expect(html).toContain('value="/a&#34;b"');
  });
});
