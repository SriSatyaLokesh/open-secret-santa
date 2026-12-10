import type { Context } from "hono";
import { createMiddleware } from "hono/factory";
import type { G } from "./groups";
import { fail } from "./http";

export type GroupRole = "admin" | "member";
export type Permission =
  | "group:update" | "group:manage_admins" | "group:manage_members" | "draw:run" | "board:read"
  | "reveal:run" | "poll:manage" | "moderation:read" | "moderation:act";

// ponytail: only permissions some role lacks are listed; every active member can read and act on their own things. Add member-level permissions with a third role.
export const ROLE_PERMISSIONS: Record<GroupRole, ReadonlySet<Permission>> = {
  member: new Set(),
  admin: new Set(["group:update", "group:manage_admins", "group:manage_members", "draw:run", "board:read", "reveal:run", "poll:manage", "moderation:read", "moderation:act"]),
};

export const can = (role: string, p: Permission): boolean => ROLE_PERMISSIONS[role as GroupRole]?.has(p) ?? false;

/**
 * The gate for /api/groups/:id and everything under it. Non-members get 404 (a group's existence isn't revealed);
 * restricted members get 403 on every route, reads included.
 */
export const requireGroupAccess = createMiddleware<G>(async (c, next) => {
  const m = await c.env.DB.prepare("SELECT role, restricted FROM group_members WHERE group_id = ? AND user_id = ?")
    .bind(c.req.param("id"), c.var.user.id).first<{ role: GroupRole; restricted: number }>();
  if (!m) return fail(c, 404, "not_found", "Not found");
  if (m.restricted) return fail(c, 403, "restricted", "Your access to this group has been restricted by an admin.");
  c.set("role", m.role);
  await next();
});

export const requirePermission = (p: Permission) =>
  createMiddleware<G>(async (c: Context<G>, next) => (can(c.var.role, p) ? next() : fail(c, 403, "forbidden", "Only an admin can do this")));
