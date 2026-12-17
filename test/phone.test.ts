import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { runCron } from "../worker/cron";
import { makeApp } from "../worker/index";
import { addAddresses, api, createUser, join } from "./helpers";

const deps = { now: () => new Date("2026-12-01T00:00:00Z") };
const REMOTE = { name: "Remote", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24", groupType: "remote", revealDate: "2027-01-05" };
const IN_PERSON = { name: "Local", budgetMin: 1, budgetMax: 2, exchangeDate: "2026-12-24" };
const REVEAL = Date.parse("2027-01-19T03:30:00.000Z");
const DAY = 864e5;
const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);
const error = (r: { status: number; body: any }) => [r.status, r.body?.error?.code];

async function setupGroup(n: number, remote = true) {
  const admin = await createUser("Admin");
  const r = await api(admin, "POST", "/api/groups", remote ? REMOTE : IN_PERSON, deps);
  const id = r.body.id as string;
  const users = [admin];
  for (let i = 1; i < n; i++) {
    const u = await createUser(`M${i}`);
    await join(u, r.body.code, deps);
    users.push(u);
  }
  return { id, code: r.body.code as string, admin, users };
}

describe("delivery phone number", () => {
  it("blocks remote draw and lists missingDetails when country and address exist without phone; adding phone clears it", async () => {
    const t = await setupGroup(4, true);
    for (const u of t.users) {
      await api(u, "PUT", `/api/groups/${t.id}/me`, { card: { address: "123 Main St" } }, deps);
    }
    // Check /me reflects phone: "" before saving phone
    expect((await api(t.users[1], "GET", `/api/groups/${t.id}/me`, undefined, deps)).body.card).toMatchObject({
      address: "123 Main St",
      phone: "",
    });

    // All 4 have country + address, but no phone: missingDetails lists all 4, cardParts lacks the details point
    const boardBefore = await api(t.admin, "GET", `/api/groups/${t.id}/board`, undefined, deps);
    expect(boardBefore.body.missingDetails).toHaveLength(4);
    const partsBefore = Object.fromEntries(
      (await api(t.admin, "GET", `/api/groups/${t.id}/admin/members`, undefined, deps)).body.map((x: any) => [x.id, x.cardParts]),
    );
    expect(partsBefore[t.users[1].id]).toBe(0);

    const drawBlocked = await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);
    expect(drawBlocked).toEqual({
      status: 422,
      body: { error: { code: "details_missing", message: "Some people still need to add their country, address or phone." } },
    });

    // Add phone for everyone
    for (const u of t.users) {
      expect((await api(u, "PUT", `/api/groups/${t.id}/me`, { card: { phone: "+91 98765 43210" } }, deps)).status).toBe(200);
    }

    const boardAfter = await api(t.admin, "GET", `/api/groups/${t.id}/board`, undefined, deps);
    expect(boardAfter.body.missingDetails).toEqual([]);
    const partsAfter = Object.fromEntries(
      (await api(t.admin, "GET", `/api/groups/${t.id}/admin/members`, undefined, deps)).body.map((x: any) => [x.id, x.cardParts]),
    );
    expect(partsAfter[t.users[1].id]).toBe(1);

    const drawOk = await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);
    expect(drawOk).toEqual({ status: 200, body: { participants: 4 } });
  });

  it("ignores sitters without phone and does not require phone in in_person groups", async () => {
    const remote = await setupGroup(5, true);
    for (const u of remote.users.slice(0, 4)) {
      await api(u, "PUT", `/api/groups/${remote.id}/me`, { card: { address: "Home", phone: "555-123-4567" } }, deps);
    }
    await api(remote.users[4], "PUT", `/api/groups/${remote.id}/me`, { sitOut: true }, deps);
    expect((await api(remote.admin, "GET", `/api/groups/${remote.id}/board`, undefined, deps)).body.missingDetails).toEqual([]);
    expect((await api(remote.admin, "POST", `/api/groups/${remote.id}/draw`, undefined, deps)).body).toEqual({ participants: 4 });

    const local = await setupGroup(4, false);
    expect((await api(local.admin, "GET", `/api/groups/${local.id}/board`, undefined, deps)).body.missingDetails).toEqual([]);
    expect((await api(local.admin, "POST", `/api/groups/${local.id}/draw`, undefined, deps)).body).toEqual({ participants: 4 });
  });

  it("validates phone formats on PUT /me", async () => {
    const t = await setupGroup(2, false);
    const putPhone = (phone: unknown) => api(t.users[1], "PUT", `/api/groups/${t.id}/me`, { card: { phone } }, deps);

    for (const bad of ["abc", "12345", "123456", "1".repeat(21), "+1 (555) 123-4567 8901234567890", "()()()()()()()", 1234567, null]) {
      const r = await putPhone(bad);
      expect([bad, r.status, r.body?.error?.code, r.body?.error?.message]).toEqual([
        bad, 400, "invalid_input", "phone must be a valid phone number (7-20 digits)",
      ]);
    }

    for (const good of ["+91 98765 43210", "(555) 123-4567", "1234567", "1".repeat(20), "  +1-800-555-0199  "]) {
      const r = await putPhone(good);
      expect([good, r.status]).toEqual([good, 200]);
      const me = await api(t.users[1], "GET", `/api/groups/${t.id}/me`, undefined, deps);
      expect(me.body.card.phone).toBe(good.trim());
    }
  });

  it("refuses clearing phone while playing in an unrevealed remote group, but allows sitters, in-person, and revealed groups", async () => {
    const t = await setupGroup(5, true);
    await addAddresses(t.id);
    const [, a, b] = t.users;
    const clear = { card: { phone: "", about: "updated" } };
    const clearSpaces = { card: { phone: "   " } };

    // Playing in open remote group: refused, and 'about' does not partially apply
    expect(error(await api(a, "PUT", `/api/groups/${t.id}/me`, clear, deps))).toEqual([400, "invalid_input"]);
    expect(error(await api(a, "PUT", `/api/groups/${t.id}/me`, clearSpaces, deps))).toEqual([400, "invalid_input"]);
    expect((await api(a, "GET", `/api/groups/${t.id}/me`, undefined, deps)).body.card).toMatchObject({ phone: "9876543210", about: "" });

    // Sitter may clear phone, and un-sitting while clearing is refused
    expect((await api(b, "PUT", `/api/groups/${t.id}/me`, { ...clear, sitOut: true }, deps)).status).toBe(200);
    expect((await api(b, "GET", `/api/groups/${t.id}/me`, undefined, deps)).body.card.phone).toBe("");
    expect(error(await api(b, "PUT", `/api/groups/${t.id}/me`, { ...clear, sitOut: false }, deps))).toEqual([400, "invalid_input"]);

    // Draw: playing member still cannot clear phone in 'drawn' or 'locked'; sitter still can
    expect((await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps)).status).toBe(200);
    expect(error(await api(a, "PUT", `/api/groups/${t.id}/me`, clear, deps))).toEqual([400, "invalid_input"]);
    expect((await api(b, "PUT", `/api/groups/${t.id}/me`, clear, deps)).status).toBe(200);

    // Racing draw while a member tries to clear phone as a sitter is blocked by draw_state <> 'open'
    await sql("UPDATE groups SET draw_state = 'drawn' WHERE id = ?", t.id).run();
    expect(error(await api(a, "PUT", `/api/groups/${t.id}/me`, { sitOut: true, card: { phone: "" } }, deps))).toEqual([409, "group_locked"]);

    // Reveal: now playing member may clear phone
    expect((await api(t.admin, "POST", `/api/groups/${t.id}/reveal`, undefined, deps)).status).toBe(200);
    expect((await api(a, "PUT", `/api/groups/${t.id}/me`, clear, deps)).status).toBe(200);
    expect((await api(a, "GET", `/api/groups/${t.id}/me`, undefined, deps)).body.card.phone).toBe("");

    // In-person group: playing member may clear phone anytime
    const local = await setupGroup(2, false);
    await api(local.users[1], "PUT", `/api/groups/${local.id}/me`, { card: { phone: "555-123-4567" } }, deps);
    expect((await api(local.users[1], "PUT", `/api/groups/${local.id}/me`, clear, deps)).status).toBe(200);
  });

  it("stops concurrent draw if someone clears phone during draw", async () => {
    const t = await setupGroup(4, true);
    await addAddresses(t.id);
    let fired = false;
    const rng = () => {
      if (!fired) {
        fired = true;
        void sql("UPDATE member_cards SET phone = '' WHERE group_id = ? AND user_id = ?", t.id, t.users[1].id).run();
      }
      return 0.5;
    };
    const res = await makeApp({ ...deps, rng }).request(`/api/groups/${t.id}/draw`, {
      method: "POST",
      headers: { cookie: t.admin.cookie },
    }, env);
    expect(res.status).toBe(409);
    expect((await res.json() as any).error.code).toBe("conflict");
    expect((await sql("SELECT count(*) n FROM assignments WHERE group_id = ?", t.id).first<any>()).n).toBe(0);
  });

  it("allows a member in an already-drawn remote group with phone = NULL to save phone while country remains locked", async () => {
    const t = await setupGroup(4, true);
    await addAddresses(t.id);
    await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);

    // Simulate an already-drawn remote group where u[1] has phone = NULL
    const target = t.users[1];

    for (const state of ["drawn", "locked"] as const) {
      await sql("UPDATE groups SET draw_state = ? WHERE id = ?", state, t.id).run();
      await sql("UPDATE member_cards SET phone = NULL WHERE group_id = ? AND user_id = ?", t.id, target.id).run();

      // Changing country is refused with 409 group_locked and does not save phone
      const badCountry = await api(target, "PUT", `/api/groups/${t.id}/me`, { country: "US", card: { phone: "+91 98765 43210" } }, deps);
      expect(error(badCountry)).toEqual([409, "group_locked"]);
      expect((await api(target, "GET", `/api/groups/${t.id}/me`, undefined, deps)).body.card.phone).toBe("");

      // Saving phone (with no country change) succeeds in both drawn and locked states
      const ok = await api(target, "PUT", `/api/groups/${t.id}/me`, { card: { phone: "+91 98765 43210" } }, deps);
      expect(ok.status).toBe(200);
      expect((await api(target, "GET", `/api/groups/${t.id}/me`, undefined, deps)).body).toMatchObject({
        country: "IN",
        card: { phone: "+91 98765 43210" },
      });
    }

    // Their Santa sees the saved phone on POST /giftee
    const santaId = (await sql("SELECT santa_id s FROM assignments WHERE group_id = ? AND giftee_id = ?", t.id, target.id).first<any>()).s;
    const santa = t.users.find((u) => u.id === santaId)!;
    const gifteeRes = await api(santa, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    expect(gifteeRes.body.giftee.card.phone).toBe("+91 98765 43210");
  });

  it("exposes card.phone on POST /giftee and GET /shared-cards while hiding blank cards and keeping phone out of board/members", async () => {
    const t = await setupGroup(4, true);
    await addAddresses(t.id);
    const [admin, a, b, c] = t.users;
    await api(a, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group", card: { about: "Likes tea", phone: "+1 555 010 9988" } }, deps);
    await api(b, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group", card: { phone: "555-111-2222" } }, deps);
    await api(c, "PUT", `/api/groups/${t.id}/me`, { cardShare: "group" }, deps);
    // Blank card for c (no address, no phone, no text, no wishlist) must stay hidden from /shared-cards
    await sql("UPDATE member_cards SET address = NULL, phone = '' WHERE group_id = ? AND user_id = ?", t.id, c.id).run();

    const shared = await api(admin, "GET", `/api/groups/${t.id}/shared-cards`, undefined, deps);
    expect(shared.body.map((x: any) => x.id).sort()).toEqual([a.id, b.id].sort());
    expect(shared.body.find((x: any) => x.id === a.id).card).toEqual({
      about: "Likes tea", allergies: "", pleaseNo: "", address: "Home", phone: "+1 555 010 9988",
    });

    // board, members, admin/members must never contain phone numbers
    for (const path of ["board", "members", "admin/members"]) {
      const r = await api(admin, "GET", `/api/groups/${t.id}/${path}`, undefined, deps);
      expect(JSON.stringify(r.body)).not.toContain("9988");
      expect(JSON.stringify(r.body)).not.toContain("2222");
    }

    // Add phone back for c and draw; check POST /giftee returns null when phone is null and string when set
    await api(c, "PUT", `/api/groups/${t.id}/me`, { card: { address: "Home", phone: "555-333-4444" } }, deps);
    await api(admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);
    const pair = await sql("SELECT giftee_id g FROM assignments WHERE group_id = ? AND santa_id = ?", t.id, admin.id).first<{ g: string }>();
    await sql("UPDATE member_cards SET phone = NULL WHERE group_id = ? AND user_id = ?", t.id, pair!.g).run();
    expect((await api(admin, "POST", `/api/groups/${t.id}/giftee`, undefined, deps)).body.giftee.card.phone).toBeNull();
  });

  it("board.notFilled treats non-empty phone as filled and whitespace-only phone as empty", async () => {
    const t = await setupGroup(4, false);
    const board = () => api(t.admin, "GET", `/api/groups/${t.id}/board`, undefined, deps).then((r) => r.body);
    expect((await board()).notFilled).toBe(4);
    await api(t.users[1], "PUT", `/api/groups/${t.id}/me`, { card: { phone: "   " } }, deps);
    expect((await board()).notFilled).toBe(4);
    await api(t.users[1], "PUT", `/api/groups/${t.id}/me`, { card: { phone: "555-123-4567" } }, deps);
    expect((await board()).notFilled).toBe(3);
  });

  it("runCron purges phone alongside address at +30d (kept at +29d) and PUT /me refuses restoring phone afterwards", async () => {
    await sql("DELETE FROM groups").run();
    const t = await setupGroup(4, true);
    await addAddresses(t.id);
    await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);
    // Also verify a member with phone only (address NULL) is purged at +30d
    await sql("UPDATE member_cards SET address = NULL WHERE group_id = ? AND user_id = ?", t.id, t.users[2].id).run();
    await sql("UPDATE groups SET reveal_at = ? WHERE id = ?", new Date(REVEAL).toISOString(), t.id).run();
    await sql("UPDATE sessions SET expires_at = '2099-01-01T00:00:00.000Z'").run();
    await runCron(env, new Date(REVEAL));

    const row = (uid = t.users[1].id) => sql("SELECT address a, phone p FROM member_cards WHERE group_id = ? AND user_id = ?", t.id, uid).first<{ a: string | null; p: string | null }>();
    expect((await runCron(env, new Date(REVEAL + 29 * DAY))).addressesPurged).toBe(0);
    expect(await row(t.users[1].id)).toEqual({ a: "Home", p: "9876543210" });
    expect(await row(t.users[2].id)).toEqual({ a: null, p: "9876543210" });

    expect((await runCron(env, new Date(REVEAL + 30 * DAY))).addressesPurged).toBe(4);
    expect(await row(t.users[1].id)).toEqual({ a: null, p: null });
    expect(await row(t.users[2].id)).toEqual({ a: null, p: null });

    const lateDeps = { now: () => new Date(REVEAL + 30 * DAY + 1000) };
    const restore = await api(t.users[1], "PUT", `/api/groups/${t.id}/me`, { card: { phone: "9876543210" } }, lateDeps);
    expect(error(restore)).toEqual([409, "group_locked"]);
    expect((await row(t.users[1].id))?.p).toBeNull();

    // Non-delivery card fields remain editable after day 30
    expect((await api(t.users[1], "PUT", `/api/groups/${t.id}/me`, { card: { about: "still works" } }, lateDeps)).status).toBe(200);
  });
});
