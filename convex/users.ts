import { mutation, query } from "./_generated/server";
import { isAdminClerkId, requireAdmin, requireUser } from "./lib/auth";
import { v } from "convex/values";

/**
 * Upsert the signed-in user's profile from their Clerk identity.
 * Name/email come from JWT claims only — never from client arguments —
 * so a client cannot impersonate another person's contact details.
 * Add `email` and `name` claims to the Clerk "convex" JWT template to
 * populate them (see README).
 */
export const ensureCurrentUser = mutation({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) throw new Error("You must be signed in.");
    const role = isAdminClerkId(identity.subject) ? "admin" : "user";
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
    if (existing) {
      await ctx.db.patch(existing._id, {
        name: identity.name ?? existing.name,
        email: identity.email ?? existing.email,
        // Role follows the env allow-list, so removing an ID revokes admin.
        role,
      });
      return existing._id;
    }
    return await ctx.db.insert("users", {
      clerkId: identity.subject,
      name: identity.name,
      email: identity.email,
      role,
      trustedLender: false,
      createdAt: Date.now(),
    });
  },
});

export const me = query({
  args: {},
  handler: async (ctx) => {
    const identity = await ctx.auth.getUserIdentity();
    if (!identity) return null;
    return await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", identity.subject))
      .unique();
  },
});

/** Admin only: mark/unmark a lender as trusted. */
export const setTrustedLender = mutation({
  args: { userId: v.id("users"), trusted: v.boolean() },
  handler: async (ctx, { userId, trusted }) => {
    await requireAdmin(ctx);
    await ctx.db.patch(userId, { trustedLender: trusted });
  },
});

/** Admin only: user directory for the admin panel (no emails exposed). */
export const listUsers = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const users = await ctx.db.query("users").collect();
    return users.map((u) => ({
      _id: u._id,
      name: u.name ?? "Neighbour",
      role: u.role,
      trustedLender: u.trustedLender,
    }));
  },
});

// Re-exported so other modules share one authorisation entry point.
export { requireUser };
