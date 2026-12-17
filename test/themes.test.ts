import { describe, expect, it } from "vitest";
import { api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const base = { name: "T", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" };
const make = async (extra: object = {}) => {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", { ...base, ...extra }, deps);
  return { admin, id: r.body.id as string, code: r.body.code as string };
};
const theme = async (t: { admin: any; id: string }) => (await api(t.admin, "GET", `/api/groups/${t.id}`)).body.theme;

describe("group theme", () => {
  it("new groups default to hum", async () => {
    expect(await theme(await make())).toBe("hum");
  });
  it("create with a theme", async () => {
    expect(await theme(await make({ theme: "diwali" }))).toBe("diwali");
  });
  it("rejects unknown or non-string themes", async () => {
    const a = await createUser("A");
    for (const theme of ["neon", 3, null]) {
      const r = await api(a, "POST", "/api/groups", { ...base, theme }, deps);
      expect(r.status).toBe(400);
      expect(r.body.error.message).toBe("theme must be hum, christmas, diwali or winter");
    }
  });
  it("admin can change it after the draw", async () => {
    const t = await make();
    for (let i = 1; i <= 3; i++) await join(await createUser(`M${i}`), t.code, deps);
    expect((await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps)).status).toBe(200);
    expect((await api(t.admin, "PATCH", `/api/groups/${t.id}`, { theme: "winter" }, deps)).status).toBe(200);
    expect(await theme(t)).toBe("winter");
  });
  it("PATCH without theme keeps it", async () => {
    const t = await make({ theme: "christmas" });
    expect((await api(t.admin, "PATCH", `/api/groups/${t.id}`, { name: "Renamed" }, deps)).status).toBe(200);
    expect(await theme(t)).toBe("christmas");
  });
  it("non-admin cannot change it", async () => {
    const t = await make();
    const m = await createUser("M");
    await join(m, t.code, deps);
    expect((await api(m, "PATCH", `/api/groups/${t.id}`, { theme: "winter" }, deps)).status).toBe(403);
  });
  it("the invite preview carries it, for someone who is not a member", async () => {
    const t = await make({ theme: "winter" });
    const u = await createUser("U");
    expect((await api(u, "GET", `/api/join/${t.code}`)).body.theme).toBe("winter");
  });
});
