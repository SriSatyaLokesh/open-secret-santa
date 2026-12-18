import { env } from "cloudflare:workers";
import { describe, expect, it } from "vitest";
import { addAddresses, api, createUser, join } from "./helpers";

const NOW = new Date("2026-12-01T00:00:00Z");
const deps = { now: () => NOW };
const sql = (q: string, ...a: unknown[]) => env.DB.prepare(q).bind(...a);

async function makeGroup(
  opts: { theme?: string; groupType?: "in_person" | "remote"; exchangeDate?: string } = {},
  memberCount = 3,
) {
  const admin = await createUser("Admin");
  const r = await api(
    admin,
    "POST",
    "/api/groups",
    {
      name: "Group",
      budgetMin: 100,
      budgetMax: 500,
      exchangeDate: opts.exchangeDate ?? "2026-12-24",
      ...(opts.theme ? { theme: opts.theme } : {}),
      ...(opts.groupType ? { groupType: opts.groupType } : {}),
      ...(opts.groupType === "remote" ? { revealDate: "2027-01-05" } : {}),
    },
    deps,
  );
  expect(r.status).toBe(200);
  const id = r.body.id as string;
  const code = r.body.code as string;
  const members = [];
  for (let i = 0; i < memberCount; i++) {
    const u = await createUser(`M${i}`);
    await join(u, code, deps);
    members.push(u);
  }
  return { admin, id, code, members };
}

const getGroups = (u: { cookie: string }, d = deps) => api(u, "GET", "/api/groups", undefined, d);

describe("GET /api/groups theme and personal needsAttention", () => {
  it("returns theme for all four themes and needsAttention: false when no tasks are pending", async () => {
    const admin = await createUser("ThemesAdmin");
    const themes = ["hum", "christmas", "diwali", "winter"] as const;
    const ids: string[] = [];
    for (const theme of themes) {
      const r = await api(
        admin,
        "POST",
        "/api/groups",
        { name: `G-${theme}`, budgetMin: 100, budgetMax: 200, exchangeDate: "2026-12-24", theme },
        deps,
      );
      expect(r.status).toBe(200);
      ids.push(r.body.id);
    }

    const list = await getGroups(admin);
    expect(list.status).toBe(200);
    expect(list.body).toHaveLength(4);
    for (let i = 0; i < themes.length; i++) {
      expect(list.body[i]).toMatchObject({
        id: ids[i],
        theme: themes[i],
        needsAttention: false,
        restricted: false,
      });
    }
  });

  it("flags missing required details only for the member missing them, clears when filled, and ignores sitters or revealed groups", async () => {
    const t = await makeGroup({ groupType: "remote" }, 3);
    // Admin and members[1], members[2] have address+phone; members[0] is missing address/phone.
    await addAddresses(t.id);
    await sql("DELETE FROM member_cards WHERE group_id = ? AND user_id = ?", t.id, t.members[0].id).run();

    // Admin has filled details -> needsAttention is false (never leaks another member's missing details).
    expect((await getGroups(t.admin)).body[0].needsAttention).toBe(false);
    // members[0] is missing address & phone -> needsAttention is true.
    expect((await getGroups(t.members[0])).body[0].needsAttention).toBe(true);

    // Filling details clears needsAttention.
    const putMe = await api(t.members[0], "PUT", `/api/groups/${t.id}/me`, { card: { address: "123 Main St", phone: "9876543210" } }, deps);
    expect(putMe.status).toBe(200);
    expect((await getGroups(t.members[0])).body[0].needsAttention).toBe(false);

    // Missing country on a member -> needsAttention is true, unless sitting out or revealed.
    await sql("UPDATE group_members SET country = NULL WHERE group_id = ? AND user_id = ?", t.id, t.members[1].id).run();
    expect((await getGroups(t.members[1])).body[0].needsAttention).toBe(true);

    await sql("UPDATE group_members SET sat_out = 1 WHERE group_id = ? AND user_id = ?", t.id, t.members[1].id).run();
    expect((await getGroups(t.members[1])).body[0].needsAttention).toBe(false);

    // Un-sit and reveal group -> stays false after reveal.
    await sql("UPDATE group_members SET sat_out = 0 WHERE group_id = ? AND user_id = ?", t.id, t.members[1].id).run();
    await sql("UPDATE groups SET draw_state = 'revealed' WHERE id = ?", t.id).run();
    expect((await getGroups(t.members[1])).body[0].needsAttention).toBe(false);
  });

  it("flags unopened drawn match, clears on POST /giftee, and stays false for sitters", async () => {
    const t = await makeGroup({}, 4);
    await sql("UPDATE group_members SET sat_out = 1 WHERE group_id = ? AND user_id = ?", t.id, t.members[3].id).run();

    const draw = await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps);
    expect(draw.status).toBe(200);

    // Active participants haven't opened their match yet -> needsAttention: true.
    expect((await getGroups(t.admin)).body[0].needsAttention).toBe(true);
    expect((await getGroups(t.members[0])).body[0].needsAttention).toBe(true);
    // Sitter -> needsAttention: false.
    expect((await getGroups(t.members[3])).body[0].needsAttention).toBe(false);

    // Opening match via POST /giftee clears needsAttention for that member only.
    const open = await api(t.members[0], "POST", `/api/groups/${t.id}/giftee`, undefined, deps);
    expect(open.status).toBe(200);
    expect((await getGroups(t.members[0])).body[0].needsAttention).toBe(false);
    expect((await getGroups(t.members[1])).body[0].needsAttention).toBe(true);
  });

  it("flags open budget poll when caller has not voted and clears after PUT /poll/vote", async () => {
    const t = await makeGroup({}, 2);
    const putPoll = await api(t.admin, "PUT", `/api/groups/${t.id}/poll`, { options: [[200, 300], [400, 500]] }, deps);
    expect(putPoll.status).toBe(200);

    expect((await getGroups(t.admin)).body[0].needsAttention).toBe(true);
    expect((await getGroups(t.members[0])).body[0].needsAttention).toBe(true);

    const vote = await api(t.members[0], "PUT", `/api/groups/${t.id}/poll/vote`, { choice: 0 }, deps);
    expect(vote.status).toBe(200);
    expect((await getGroups(t.members[0])).body[0].needsAttention).toBe(false);
    expect((await getGroups(t.admin)).body[0].needsAttention).toBe(true);
  });

  it("flags giftee for unconfirmed sent gift and Santa for overdue send, clearing on POST /received and POST /sent", async () => {
    const t = await makeGroup({ exchangeDate: "2026-12-24" }, 3);
    expect((await api(t.admin, "POST", `/api/groups/${t.id}/draw`, undefined, deps)).status).toBe(200);

    // Open match for everyone so unopened-match doesn't mask gift/overdue checks.
    const all = [t.admin, ...t.members];
    for (const u of all) await api(u, "POST", `/api/groups/${t.id}/giftee`, undefined, deps);

    // Before LATE_AT (2026-12-22T03:30:00.000Z for 2026-12-24 in Asia/Kolkata): nobody has sent yet, but not overdue -> all false.
    const beforeLateDeps = { now: () => new Date("2026-12-22T03:29:59.000Z") };
    for (const u of all) expect((await getGroups(u, beforeLateDeps)).body[0].needsAttention).toBe(false);

    // Find admin's giftee and Santa.
    const adminGifteeRow = (await sql("SELECT giftee_id id FROM assignments WHERE group_id = ? AND santa_id = ?", t.id, t.admin.id).first<{ id: string }>())!;
    const adminGiftee = all.find((u) => u.id === adminGifteeRow.id)!;

    // Admin marks gift sent -> giftee needsAttention becomes true, clears on POST /received.
    expect((await api(t.admin, "POST", `/api/groups/${t.id}/sent`, undefined, deps)).status).toBe(200);
    expect((await getGroups(adminGiftee)).body[0].needsAttention).toBe(true);
    expect((await getGroups(t.admin)).body[0].needsAttention).toBe(false);

    expect((await api(adminGiftee, "POST", `/api/groups/${t.id}/received`, undefined, deps)).status).toBe(200);
    expect((await getGroups(adminGiftee)).body[0].needsAttention).toBe(false);

    // At LATE_AT (2026-12-22T03:30:00.000Z): Santas with sent_at IS NULL become overdue -> needsAttention: true.
    const lateDeps = { now: () => new Date("2026-12-22T03:30:00.000Z") };
    // Admin already sent, so admin stays false; others haven't sent, so they are true.
    expect((await getGroups(t.admin, lateDeps)).body[0].needsAttention).toBe(false);
    expect((await getGroups(adminGiftee, lateDeps)).body[0].needsAttention).toBe(true);

    // Marking sent clears overdue needsAttention for Santa.
    expect((await api(adminGiftee, "POST", `/api/groups/${t.id}/sent`, undefined, lateDeps)).status).toBe(200);
    expect((await getGroups(adminGiftee, lateDeps)).body[0].needsAttention).toBe(false);
  });

  it("flags admin for pending join requests before reveal, clears on approve/decline, and never flags non-admins or revealed groups", async () => {
    const t = await makeGroup({}, 2);
    const outsider = await createUser("Outsider");
    const ask = await api(outsider, "POST", `/api/join/${t.code}`, { country: "IN" }, deps);
    expect(ask.status).toBe(202);

    // Admin sees needsAttention: true; non-admin member sees false.
    expect((await getGroups(t.admin)).body[0].needsAttention).toBe(true);
    expect((await getGroups(t.members[0])).body[0].needsAttention).toBe(false);

    // Decline clears it.
    expect((await api(t.admin, "POST", `/api/groups/${t.id}/join-requests/${outsider.id}/decline`, undefined, deps)).status).toBe(200);
    expect((await getGroups(t.admin)).body[0].needsAttention).toBe(false);

    // Another pending request, then approve clears it.
    const outsider2 = await createUser("Outsider2");
    expect((await api(outsider2, "POST", `/api/join/${t.code}`, { country: "IN" }, deps)).status).toBe(202);
    expect((await getGroups(t.admin)).body[0].needsAttention).toBe(true);
    expect((await api(t.admin, "POST", `/api/groups/${t.id}/join-requests/${outsider2.id}/approve`, undefined, deps)).status).toBe(200);
    expect((await getGroups(t.admin)).body[0].needsAttention).toBe(false);

    // Pending request on a revealed group -> stays false.
    const outsider3 = await createUser("Outsider3");
    expect((await api(outsider3, "POST", `/api/join/${t.code}`, { country: "IN" }, deps)).status).toBe(202);
    await sql("UPDATE groups SET draw_state = 'revealed' WHERE id = ?", t.id).run();
    expect((await getGroups(t.admin)).body[0].needsAttention).toBe(false);
  });

  it("returns theme: 'hum' and needsAttention: false for restricted members even when tasks apply", async () => {
    const t = await makeGroup({ theme: "diwali", groupType: "remote" }, 3);
    await addAddresses(t.id);
    // Create open poll, missing details, and restrict members[0].
    await api(t.admin, "PUT", `/api/groups/${t.id}/poll`, { options: [[100, 200], [300, 400]] }, deps);
    await sql("DELETE FROM member_cards WHERE group_id = ? AND user_id = ?", t.id, t.members[0].id).run();
    expect((await api(t.admin, "POST", `/api/groups/${t.id}/members/${t.members[0].id}/restrict`, undefined, deps)).status).toBe(200);

    const res = await getGroups(t.members[0]);
    expect(res.status).toBe(200);
    expect(res.body[0]).toMatchObject({
      id: t.id,
      restricted: true,
      theme: "hum",
      needsAttention: false,
    });
  });
});
