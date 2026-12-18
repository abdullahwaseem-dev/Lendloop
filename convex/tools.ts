import { mutation, query } from "./_generated/server";
import { requireAdmin, requireUser } from "./lib/auth";
import { CATEGORIES } from "./schema";
import { v } from "convex/values";

/**
 * Public, signed-out view. Data minimisation by design: name + category
 * only — no owner identity, condition, or description leaves the server
 * until a neighbour signs in.
 */
export const publicTools = query({
  args: {},
  handler: async (ctx) => {
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_status", (q) => q.eq("status", "available"))
      .collect();
    return tools.map((t) => ({
      _id: t._id,
      name: t.name,
      category: t.category,
    }));
  },
});

/** Signed-in board: every non-removed tool with availability. */
export const listTools = query({
  args: { category: v.optional(v.string()) },
  handler: async (ctx, { category }) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db.query("tools").collect();
    const visible = tools.filter(
      (t) =>
        t.status !== "removed" && (!category || t.category === category),
    );
    return await Promise.all(
      visible.map(async (t) => {
        const owner = await ctx.db.get(t.ownerId);
        return {
          ...t,
          ownerName: owner?.name ?? "Neighbour",
          ownerTrusted: owner?.trustedLender ?? false,
          isMine: t.ownerId === me._id,
        };
      }),
    );
  },
});

export const myListings = query({
  args: {},
  handler: async (ctx) => {
    const me = await requireUser(ctx);
    const tools = await ctx.db
      .query("tools")
      .withIndex("by_owner", (q) => q.eq("ownerId", me._id))
      .collect();
    return tools.filter((t) => t.status !== "removed");
  },
});

const toolFields = {
  name: v.string(),
  category: v.string(),
  condition: v.string(),
  description: v.string(),
};

function validateTool(fields: {
  name: string;
  category: string;
  condition: string;
  description: string;
}) {
  if (!fields.name.trim()) throw new Error("Tool name is required.");
  if (!(CATEGORIES as readonly string[]).includes(fields.category)) {
    throw new Error(`Category must be one of: ${CATEGORIES.join(", ")}`);
  }
  if (fields.name.length > 80 || fields.description.length > 500) {
    throw new Error("Name or description is too long.");
  }
}

export const createTool = mutation({
  args: toolFields,
  handler: async (ctx, fields) => {
    const me = await requireUser(ctx);
    validateTool(fields);
    const now = Date.now();
    return await ctx.db.insert("tools", {
      ...fields,
      name: fields.name.trim(),
      ownerId: me._id,
      status: "available",
      createdAt: now,
      updatedAt: now,
    });
  },
});

/** Owners edit their own listings; admins may edit any (moderation). */
export const updateTool = mutation({
  args: { toolId: v.id("tools"), ...toolFields },
  handler: async (ctx, { toolId, ...fields }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool || tool.status === "removed") throw new Error("Tool not found.");
    if (tool.ownerId !== me._id && me.role !== "admin") {
      throw new Error("You can only edit your own listings.");
    }
    validateTool(fields);
    await ctx.db.patch(toolId, { ...fields, updatedAt: Date.now() });
  },
});

/** Soft delete. Owner or admin (admin removal is a moderation action). */
export const removeTool = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    const me = await requireUser(ctx);
    const tool = await ctx.db.get(toolId);
    if (!tool) throw new Error("Tool not found.");
    if (tool.ownerId !== me._id && me.role !== "admin") {
      throw new Error("You can only remove your own listings.");
    }
    const active = await ctx.db
      .query("requests")
      .withIndex("by_tool", (q) => q.eq("toolId", toolId))
      .collect();
    if (active.some((r) => r.status === "approved")) {
      throw new Error("This tool is currently on loan and cannot be removed.");
    }
    await ctx.db.patch(toolId, { status: "removed", updatedAt: Date.now() });
  },
});

/** Admin convenience wrapper making the moderation intent explicit. */
export const adminRemoveTool = mutation({
  args: { toolId: v.id("tools") },
  handler: async (ctx, { toolId }) => {
    await requireAdmin(ctx);
    await ctx.db.patch(toolId, { status: "removed", updatedAt: Date.now() });
  },
});
