import type { Doc } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";

type Ctx = QueryCtx | MutationCtx;

/**
 * Resolve the signed-in Clerk identity to a LendLoop user row.
 * Throws when unauthenticated or when the user row has not been created yet
 * (the client calls users.ensureCurrentUser right after sign-in).
 * Every protected function goes through here — authorisation is enforced
 * in Convex, never trusted from the UI.
 */
export async function requireUser(ctx: Ctx): Promise<Doc<"users">> {
  const identity = await ctx.auth.getUserIdentity();
  if (!identity) throw new Error("You must be signed in.");
  const user = await ctx.db
    .query("users")
    .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
    .unique();
  if (!user) throw new Error("User profile not initialised yet.");
  return user;
}

export async function requireAdmin(ctx: Ctx): Promise<Doc<"users">> {
  const user = await requireUser(ctx);
  if (user.role !== "admin") throw new Error("Admin access required.");
  return user;
}

/** Admins are designated by Clerk user ID in a Convex env var, so no
 *  client-supplied flag can ever grant admin. */
export function isAdminClerkId(clerkId: string): boolean {
  const ids = (process.env.ADMIN_CLERK_USER_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return ids.includes(clerkId);
}

export function assertIsoDate(value: string, field: string): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new Error(`${field} must be a date in YYYY-MM-DD format.`);
  }
}
