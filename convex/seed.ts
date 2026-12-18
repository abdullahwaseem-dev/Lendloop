import { internalMutation } from "./_generated/server";

/**
 * Demo seed — run once from the Convex dashboard or CLI:
 *   npx convex run seed:seedDemo
 * Creates a demo neighbour with a few tools so the public board has
 * content before real users sign up. Safe to run twice (no-op if the
 * demo user already exists). Delete the demo user/tools before launch.
 */
export const seedDemo = internalMutation({
  args: {},
  handler: async (ctx) => {
    const existing = await ctx.db
      .query("users")
      .withIndex("by_clerk_id", (q) => q.eq("clerkId", "demo-neighbour"))
      .unique();
    if (existing) return { seeded: false, reason: "demo data exists" };

    const now = Date.now();
    const ownerId = await ctx.db.insert("users", {
      clerkId: "demo-neighbour",
      name: "Demo Neighbour",
      role: "user",
      trustedLender: true,
      createdAt: now,
    });
    const demoTools = [
      {
        name: "Cordless drill driver",
        category: "Power tools",
        condition: "Good — two batteries included",
        description: "18V drill/driver with bits, charger and carry case.",
      },
      {
        name: "Extension ladder (6 m)",
        category: "Hand tools",
        condition: "Sturdy, recently inspected",
        description: "Aluminium extension ladder for gutters and roof work.",
      },
      {
        name: "Pressure washer",
        category: "Cleaning",
        condition: "Works well, patio head included",
        description: "Great for driveways and decking; hose included.",
      },
      {
        name: "Folding tables x2",
        category: "Party & events",
        condition: "Light scratches, very stable",
        description: "Two 6ft folding tables for garden parties.",
      },
    ];
    for (const tool of demoTools) {
      await ctx.db.insert("tools", {
        ...tool,
        ownerId,
        status: "available",
        createdAt: now,
        updatedAt: now,
      });
    }
    return { seeded: true, tools: demoTools.length };
  },
});
