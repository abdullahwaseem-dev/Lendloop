"use node";

import { internal } from "./_generated/api";
import { internalAction } from "./_generated/server";
import { signPayload } from "./lib/hmac";
import { v } from "convex/values";

/**
 * Convex -> n8n request notifications.
 *
 * Payload is deliberately minimal: event, IDs, status and dates. No names,
 * emails or descriptions — n8n fetches what it needs through the signed
 * HTTP endpoints in convex/http.ts. The body is HMAC-signed with
 * N8N_WEBHOOK_SECRET; n8n verifies before acting. Failures retry with
 * backoff and every outcome lands in the automationEvents audit log.
 */
export const notifyRequest = internalAction({
  args: {
    requestId: v.id("requests"),
    event: v.string(),
    status: v.string(),
    toolId: v.id("tools"),
    borrowerId: v.id("users"),
    ownerId: v.id("users"),
    startDate: v.string(),
    endDate: v.string(),
  },
  handler: async (ctx, args) => {
    const url = process.env.N8N_REQUEST_WEBHOOK_URL;
    const secret = process.env.N8N_WEBHOOK_SECRET;
    const idempotencyKey = `notify:${args.requestId}:${args.event}`;
    if (!url || !secret) {
      await ctx.runMutation(internal.automation.logEvent, {
        requestId: args.requestId,
        type: args.event,
        status: "skipped",
        detail: "n8n webhook not configured (env vars missing)",
        idempotencyKey: `${idempotencyKey}:skipped`,
      });
      return;
    }

    const body = JSON.stringify({
      event: args.event,
      requestId: args.requestId,
      status: args.status,
      toolId: args.toolId,
      borrowerId: args.borrowerId,
      ownerId: args.ownerId,
      startDate: args.startDate,
      endDate: args.endDate,
      sentAt: new Date().toISOString(),
    });
    const signature = await signPayload(secret, body);

    let lastError = "";
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const response = await fetch(url, {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-lendloop-signature": signature,
            "x-idempotency-key": idempotencyKey,
          },
          body,
        });
        if (response.ok) {
          await ctx.runMutation(internal.automation.logEvent, {
            requestId: args.requestId,
            type: args.event,
            status: "sent",
            detail: `n8n webhook accepted (attempt ${attempt})`,
            idempotencyKey,
          });
          return;
        }
        lastError = `HTTP ${response.status}`;
      } catch (error) {
        lastError = error instanceof Error ? error.message : String(error);
      }
      if (attempt < 3) {
        await new Promise((resolve) =>
          setTimeout(resolve, attempt * 1000),
        );
      }
    }

    await ctx.runMutation(internal.automation.logEvent, {
      requestId: args.requestId,
      type: args.event,
      status: "failed",
      detail: `n8n webhook failed after 3 attempts: ${lastError}`,
      idempotencyKey: `${idempotencyKey}:failed`,
    });
  },
});
