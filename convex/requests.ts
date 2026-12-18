import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalMutation,
  internalQuery,
  mutation,
  query,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { assertIsoDate, requireAdmin, requireUser } from "./lib/auth";
import { v } from "convex/values";

function overlaps(aStart: string, aEnd: string, bStart: string, bEnd: string) {
  return aStart <= bEnd && bStart <= aEnd;
}

async function assertNoApprovedOverlap(
  ctx: QueryCtx | MutationCtx,
  toolId: Id<"tools">,
  startDate: string,
  endDate: string,
  exceptId?: Id<"requests">,
) {
  const existing = await ctx.db
    .query("requests")
    .withIndex("by_tool", (q) => q.eq("toolId", toolId))
    .collect();
  const clash = existing.some(
    (r) =>
      r._id !== exceptId &&
      r.status === "approved" &&
      overlaps(startDate, endDate, r.startDate, r.endDate),
  );
  if (clash) {
    throw new Error("That tool is already booked for part of those dates.");
  }
}

/**
 * Queue a signed, minimal notification to n8n. Only IDs, status and dates
 * leave Convex; n8n resolves contact details through the signed HTTP
 * endpoints when it actually needs them.
 */
async function scheduleNotification(
  ctx: MutationCtx,
  request: Doc<"requests">,
  event: string,
) {
  await ctx.scheduler.runAfter(0, internal.webhooks.notifyRequest, {
    requestId: request._id,
    event,
    status: request.status,
    toolId: request.toolId,
    borrowerId: request.borrowerId,
    ownerId: request.ownerId,
    startDate: request.startDate,
    endDate: request.endDate,
  });
}

async function enrich(ctx: QueryCtx, requests: Doc<"requests">[]) {
  return await Promise.all(
    requests.map(async (r) => {
      const [tool, borrower, owner] = await Promise.all([
        ctx.db.get(r.toolId),
        ctx.db.get(r.borrowerId),
        ctx.db.get(r.ownerId),
      ]);
      return {
        ...r,
        toolName: tool?.name ?? "(removed tool)",
        borrowerName: borrower?.name ?? "Neighbour",
        ownerName: owner?.name ?? "Neighbour",
      };
    }),
  );
}

export const createRequest = mutation({
  args: {
    toolId: v.id("tools"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, { toolId, startDate, endDate }) => {
    const me = await requireUser(ctx);
    assertIsoDate(startDate, "Start date");
    assertIsoDate(endDate, "End date");
    if (endDate < startDate) throw new Error("End date is before start date.");
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.status === "removed") throw new Error("Tool not found.");
    if (tool.ownerId === me._id) {
      throw new Error("You cannot borrow your own tool.");
    }
    await assertNoApprovedOverlap(ctx, toolId, startDate, endDate);
    const requestId = await ctx.db.insert("requests", {
      toolId,
      borrowerId: me._id,
      ownerId: tool.ownerId,
      startDate,
      endDate,
      status: "pending",
      createdAt: Date.now(),
      reminderCount: 0,
    });
    const request = (await ctx.db.get(requestId))!;
    await scheduleNotification(ctx, request, "request.created");
    return requestId;
  },
});

/** Only the tool's owner may approve or decline. */
export const decideRequest = mutation({
  args: {
    requestId: v.id("requests"),
    decision: v.union(v.literal("approved"), v.literal("declined")),
  },
  handler: async (ctx, { requestId, decision }) => {
    const me = await requireUser(ctx);
    const request = await ctx.db.get(requestId);
    if (!request) throw new Error("Request not found.");
    if (request.ownerId !== me._id) {
      throw new Error("Only the tool owner can decide this request.");
    }
    if (request.status !== "pending") {
      throw new Error("This request has already been decided.");
    }
    if (decision === "approved") {
      await assertNoApprovedOverlap(
        ctx,
        request.toolId,
        request.startDate,
        request.endDate,
        requestId,
      );
      await ctx.db.patch(request.toolId, {
        status: "on_loan",
        updatedAt: Date.now(),
      });
    }
    await ctx.db.patch(requestId, {
      status: decision,
      decidedAt: Date.now(),
    });
    const updated = (await ctx.db.get(requestId))!;
    await scheduleNotification(ctx, updated, `request.${decision}`);
  },
});

/** Borrower or owner confirms the tool came back. */
export const markReturned = mutation({
  args: { requestId: v.id("requests") },
  handler: async (ctx, { requestId }) => {
    const me = await requireUser(ctx);
    const request = await ctx.db.get(requestId);
    if (!request) throw new Error("Request not found.");
    if (request.borrowerId !== me._id && request.ownerId !== me._id) {
      throw new Error("Only the borrower or owner can mark this returned.");
    }
    if (request.status !== "approved") {
      throw new Error("Only an approved loan can be marked returned.");
    }
    await ctx.db.patch(requestId, {
      status: "returned",
      returnedAt: Date.now(),
    });
    await ctx.db.patch(request.toolId, {
      status: "available",
      updatedAt: Date.now(),
    });
    const updated = (await ctx.db.get(requestId))!;
    await scheduleNotification(ctx, updated, "request.returned");
  },
});

/** Borrower may cancel their own pending request. */
export const cancelRequest = mutation({
  args: { requestId: v.id("requests") },
  handler: async (ctx, { requestId }) => {
    const me = await requireUser(ctx);
    const request = await ctx.db.get(requestId);
    if (!request) throw new Error("Request not found.");
    if (request.borrowerId !== me._id) {
      throw new Error("Only the borrower can cancel this request.");
    }
    if (request.status !== "pending") {
      throw new Error("Only a pending request can be cancelled.");
    }
    await ctx.db.patch(requestId, { status: "cancelled" });
  },
});

export const myRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const rows = await ctx.db
      .query("requests")
      .withIndex("by_borrower", (q) => q.eq("borrowerId", me._id))
      .collect();
    return await enrich(ctx, rows);
  },
});

export const incomingRequests = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const rows = await ctx.db
      .query("requests")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .collect();
    return await enrich(ctx, rows);
  },
});

/** Admin only: every loan, for moderation and support. */
export const allLoans = query({
  args: {},
  handler: async (ctx) => {
    await requireAdmin(ctx);
    const rows = await ctx.db.query("requests").collect();
    return await enrich(ctx, rows);
  },
});

/**
 * Internal: overdue approved loans for the n8n reminder workflow.
 * Returns the minimum n8n needs to remind the borrower — no owner
 * details, no tool description, no unrelated users.
 */
export const overdueLoans = internalQuery({
  args: { today: v.string() },
  handler: async (ctx, { today }) => {
    const approved = await ctx.db
      .query("requests")
      .withIndex("by_status", (q) => q.eq("status", "approved"))
      .collect();
    const overdue = approved.filter((r) => r.endDate < today);
    return await Promise.all(
      overdue.map(async (r) => {
        const [tool, borrower] = await Promise.all([
          ctx.db.get(r.toolId),
          ctx.db.get(r.borrowerId),
        ]);
        return {
          requestId: r._id,
          toolName: tool?.name ?? "(removed tool)",
          borrowerName: borrower?.name ?? "Neighbour",
          borrowerEmail: borrower?.email ?? null,
          endDate: r.endDate,
          reminderCount: r.reminderCount,
        };
      }),
    );
  },
});

/**
 * Internal, idempotent reminder write-back from n8n. Replaying the same
 * idempotencyKey is a no-op, so n8n retries cannot double-count reminders.
 */
export const recordReminder = internalMutation({
  args: {
    requestId: v.id("requests"),
    idempotencyKey: v.string(),
    channel: v.string(),
  },
  handler: async (ctx, { requestId, idempotencyKey, channel }) => {
    const seen = await ctx.db
      .query("automationEvents")
      .withIndex("by_idempotency_key", (q) =>
        q.eq("idempotencyKey", idempotencyKey),
      )
      .unique();
    if (seen) return { duplicate: true };
    const request = await ctx.db.get(requestId);
    if (!request) throw new Error("Request not found.");
    await ctx.db.patch(requestId, {
      reminderCount: request.reminderCount + 1,
      lastReminderAt: Date.now(),
    });
    await ctx.db.insert("automationEvents", {
      requestId,
      type: "overdue_reminder",
      status: "reminder_sent",
      detail: `Reminder sent via ${channel}`,
      idempotencyKey,
      createdAt: Date.now(),
    });
    return { duplicate: false };
  },
});
