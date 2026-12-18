import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";

export const CATEGORIES = [
  "Power tools",
  "Hand tools",
  "Garden",
  "Kitchen",
  "Cleaning",
  "Party & events",
  "Other",
] as const;

export default defineSchema({
  users: defineTable({
    clerkId: v.string(),
    name: v.optional(v.string()),
    // Only stored when the Clerk JWT template includes an email claim.
    // Used solely so n8n can notify the right person about their own loans.
    email: v.optional(v.string()),
    role: v.union(v.literal("admin"), v.literal("user")),
    trustedLender: v.boolean(),
    createdAt: v.number(),
  }).index("by_clerk_id", ["clerkId"]),

  tools: defineTable({
    ownerId: v.id("users"),
    name: v.string(),
    category: v.string(),
    condition: v.string(),
    description: v.string(),
    // "removed" is a soft delete so loan history stays auditable.
    status: v.union(
      v.literal("available"),
      v.literal("on_loan"),
      v.literal("removed"),
    ),
    createdAt: v.number(),
    updatedAt: v.number(),
  })
    .index("by_owner", ["ownerId"])
    .index("by_status", ["status"]),

  requests: defineTable({
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    ownerId: v.id("users"),
    // ISO dates (YYYY-MM-DD); lexicographic order == chronological order.
    startDate: v.string(),
    endDate: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("approved"),
      v.literal("declined"),
      v.literal("returned"),
      v.literal("cancelled"),
    ),
    createdAt: v.number(),
    decidedAt: v.optional(v.number()),
    returnedAt: v.optional(v.number()),
    reminderCount: v.number(),
    lastReminderAt: v.optional(v.number()),
  })
    .index("by_borrower", ["borrowerId"])
    .index("by_owner", ["ownerId"])
    .index("by_tool", ["toolId"])
    .index("by_status", ["status"]),

  // Audit trail for every automation touch (webhook sent, reminder written
  // back, failures). idempotencyKey is unique in practice: write-backs check
  // for an existing row before inserting, so retries are safe.
  automationEvents: defineTable({
    requestId: v.optional(v.id("requests")),
    type: v.string(),
    status: v.union(
      v.literal("sent"),
      v.literal("delivered"),
      v.literal("failed"),
      v.literal("skipped"),
      v.literal("reminder_sent"),
    ),
    detail: v.string(),
    idempotencyKey: v.string(),
    createdAt: v.number(),
  })
    .index("by_request", ["requestId"])
    .index("by_idempotency_key", ["idempotencyKey"]),
});
