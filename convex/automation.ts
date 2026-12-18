import {
  internalMutation,
  query,
} from "./_generated/server";
import { requireUser } from "./lib/auth";
import { v } from "convex/values";

const eventStatus = v.union(
  v.literal("sent"),
  v.literal("delivered"),
  v.literal("failed"),
  v.literal("skipped"),
  v.literal("reminder_sent"),
);

/** Idempotent audit-log insert used by webhook actions and n8n write-backs. */
export const logEvent = internalMutation({
  args: {
    requestId: v.optional(v.id("requests")),
    type: v.string(),
    status: eventStatus,
    detail: v.string(),
    idempotencyKey: v.string(),
  },
  handler: async (ctx, args) => {
    const seen = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotency_key", (q) =>
        q.eq("idempotencyKey", args.idempotencyKey),
      )
      .unique();
    if (seen) return { duplicate: true };
    await ctx.db.insert("automationEvents", {
      ...args,
      createdAt: Date.now(),
    });
    return { duplicate: false };
  },
});

/**
 * Recent automation activity for one loan. Visible only to the borrower,
 * the owner, or an admin — enforced here, not in the UI.
 */
export const activityForRequest = query({
  args: { requestId: v.id("requests") },
  handler: async (ctx, { requestId }) => {
    const me = await requireUser(ctx);
    const request = await ctx.db.get(requestId);
    if (!request) throw new Error("Request not found.");
    if (
      request.borrowerId !== me._id &&
      request.ownerId !== me._id &&
      me.role !== "admin"
    ) {
      throw new Error("You cannot view activity for this loan.");
    }
    const events = await ctx.db
      .query("automationEvents")
      .withIndex("by_request", (q) => q.eq("requestId", requestId))
      .collect();
    return events
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 10)
      .map((e) => ({
        _id: e._id,
        type: e.type,
        status: e.status,
        detail: e.detail,
        createdAt: e.createdAt,
      }));
  },
});
