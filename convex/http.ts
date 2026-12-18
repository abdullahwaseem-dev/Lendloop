import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { httpAction } from "./_generated/server";
import { verifyPayload } from "./lib/hmac";
import { httpRouter } from "convex/server";

/**
 * Signed HTTP endpoints for n8n -> Convex traffic. Served from the
 * deployment's .convex.site domain.
 *
 * Every request must carry `x-lendloop-signature: sha256=<hmac>` where the
 * HMAC (key: N8N_WEBHOOK_SECRET) is computed over:
 *   - POSTs: the exact raw request body
 *   - GET /overdue-loans: `${x-lendloop-timestamp}.GET./overdue-loans`
 *     with a timestamp no older than 5 minutes (replay protection).
 * Unsigned or badly signed requests get 401 and nothing is read/written.
 */

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

const http = httpRouter();

http.route({
  path: "/overdue-loans",
  method: "GET",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.N8N_WEBHOOK_SECRET;
    if (!secret) return json({ error: "not configured" }, 503);
    const timestamp = request.headers.get("x-lendloop-timestamp") ?? "";
    const ageMs = Date.now() - Number(timestamp);
    if (!timestamp || Number.isNaN(ageMs) || Math.abs(ageMs) > 5 * 60_000) {
      return json({ error: "stale or missing timestamp" }, 401);
    }
    const ok = await verifyPayload(
      secret,
      `${timestamp}.GET./overdue-loans`,
      request.headers.get("x-lendloop-signature"),
    );
    if (!ok) return json({ error: "bad signature" }, 401);

    const today = new Date().toISOString().slice(0, 10);
    const loans = await ctx.runQuery(internal.requests.overdueLoans, {
      today,
    });
    return json({ today, loans });
  }),
});

http.route({
  path: "/reminder-writeback",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.N8N_WEBHOOK_SECRET;
    if (!secret) return json({ error: "not configured" }, 503);
    const raw = await request.text();
    const ok = await verifyPayload(
      secret,
      raw,
      request.headers.get("x-lendloop-signature"),
    );
    if (!ok) return json({ error: "bad signature" }, 401);

    let payload: {
      requestId?: string;
      idempotencyKey?: string;
      channel?: string;
    };
    try {
      payload = JSON.parse(raw);
    } catch {
      return json({ error: "invalid JSON" }, 400);
    }
    if (!payload.requestId || !payload.idempotencyKey) {
      return json({ error: "requestId and idempotencyKey required" }, 400);
    }
    const result = await ctx.runMutation(internal.requests.recordReminder, {
      requestId: payload.requestId as Id<"requests">,
      idempotencyKey: payload.idempotencyKey,
      channel: payload.channel ?? "mock",
    });
    return json({ ok: true, ...result });
  }),
});

http.route({
  path: "/automation-event",
  method: "POST",
  handler: httpAction(async (ctx, request) => {
    const secret = process.env.N8N_WEBHOOK_SECRET;
    if (!secret) return json({ error: "not configured" }, 503);
    const raw = await request.text();
    const ok = await verifyPayload(
      secret,
      raw,
      request.headers.get("x-lendloop-signature"),
    );
    if (!ok) return json({ error: "bad signature" }, 401);

    let payload: {
      requestId?: string;
      type?: string;
      detail?: string;
      idempotencyKey?: string;
    };
    try {
      payload = JSON.parse(raw);
    } catch {
      return json({ error: "invalid JSON" }, 400);
    }
    if (!payload.idempotencyKey) {
      return json({ error: "idempotencyKey required" }, 400);
    }
    const result = await ctx.runMutation(internal.automation.logEvent, {
      requestId: payload.requestId as Id<"requests"> | undefined,
      type: payload.type ?? "n8n.notification",
      status: "delivered",
      detail: payload.detail ?? "Notification delivered by n8n",
      idempotencyKey: payload.idempotencyKey,
    });
    return json({ ok: true, ...result });
  }),
});

export default http;
