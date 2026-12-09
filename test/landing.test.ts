import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { makeApp } from "../worker/index";

// ASSETS stub echoes the asset path the Worker asked for.
const assets = { fetch: async (u: string | URL) => new Response(new URL(u).pathname) } as unknown as Fetcher;
const home = async (init: RequestInit = {}, q = "") => (await makeApp().request("/" + q, init, { ...env, ASSETS: assets })).text();

describe("front door", () => {
  it("serves the marketing page to signed-out visitors", async () => {
    expect(await home()).toBe("/landing/");
  });
  it("serves the app to anyone with a session cookie", async () => {
    expect(await home({ headers: { cookie: "ss_session=x" } })).toBe("/start");
  });
  it("serves the app for old ?next and ?error links", async () => {
    expect(await home({}, "?next=%2Fgroups")).toBe("/start");
  });
});
