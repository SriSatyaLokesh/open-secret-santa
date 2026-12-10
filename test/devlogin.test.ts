import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { makeApp } from "../worker/index";
import { createUser } from "./helpers";

const call = (url: string, vars: Record<string, string> = {}) =>
  makeApp().request(url, { redirect: "manual" }, { ...env, ...vars });
/** The dev form posts; `url`'s query becomes the form body. */
const submit = (url: string, vars: Record<string, string> = {}) => {
  const u = new URL(url);
  return makeApp().request(u.origin + u.pathname, { method: "POST", redirect: "manual", body: new URLSearchParams(u.search) }, { ...env, ...vars });
};

describe("local dev sign-in", () => {
  it("is off without DEV_LOGIN", async () => {
    expect((await submit("http://localhost/auth/dev?email=x@example.com")).status).toBe(404);
    expect(new URL((await call("http://localhost/auth/google/start")).headers.get("location")!).host).toBe("accounts.google.com");
  });

  it("is off on a non-loopback host even with DEV_LOGIN", async () => {
    const on = { DEV_LOGIN: "1" };
    expect((await submit("https://secret-santa.example.com/auth/dev?email=x@example.com", on)).status).toBe(404);
    expect(new URL((await call("https://secret-santa.example.com/auth/google/start", on)).headers.get("location")!).host).toBe("accounts.google.com");
  });

  it("signs in as an existing user by email on localhost", async () => {
    const u = await createUser("Dev Person");
    const on = { DEV_LOGIN: "1" };
    expect((await call("http://localhost/auth/google/start?next=/groups/x", on)).headers.get("location")).toBe("/dev-sign-in?next=%2Fgroups%2Fx");
    expect((await call(`http://localhost/auth/dev?email=${u.email}`, on)).status).toBe(404); // a link can't sign anyone in
    const res = await submit(`http://localhost/auth/dev?email=${u.email}&next=//evil.com`, on);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/groups");
    const set = res.headers.getSetCookie().find((c) => c.startsWith("ss_session="))!;
    expect(set).not.toMatch(/;\s*Secure/i);
    const token = set.split(";")[0];
    const me = await makeApp().request("http://localhost/api/me", { headers: { cookie: token } }, env);
    expect(((await me.json()) as any).id).toBe(u.id);
  });

  it("sends you to the web app's form when the email is missing or bad", async () => {
    const on = { DEV_LOGIN: "1" };
    expect((await submit("http://localhost/auth/dev?next=/groups/x", on)).headers.get("location")).toBe("/dev-sign-in?next=%2Fgroups%2Fx");
    expect((await submit("http://localhost/auth/dev?email=nope&next=//evil.com", on)).headers.get("location")).toBe("/dev-sign-in?next=%2Fgroups&error=email");
  });
});
