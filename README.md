# LendLoop

A neighbourhood tool-lending board: list tools you own, borrow what you
need for a date range, approve/decline requests, and mark loans returned.
Built with **Next.js (App Router) + TypeScript**, **Clerk** for auth,
**Convex** for data/backend, and **n8n** for automations.

## Features

- **Public board** — signed-out visitors see available tools (name +
  category only, no owner details) and a "Sign in to lend or borrow"
  button wired to Clerk.
- **Signed-in members** — list a tool (name, category, condition,
  description), request to borrow for a date range, approve/decline
  requests on their own tools, mark loans returned, filter the board by
  category, and use **My listings / My requests / Incoming requests**
  views. Overlapping approved bookings are rejected server-side.
- **Roles** — admins can remove any listing, view all loans, and mark a
  lender **Trusted Lender**. Users can only CRUD their own listings and act
  on requests involving their own tools or borrowing. All of this is
  enforced in Convex functions (`convex/lib/auth.ts`), not just the UI.
- **Automations (n8n)**
  1. *Request notifications* — Convex calls an n8n webhook when a borrow
     request is created/approved/declined/returned; n8n notifies the
     relevant user (mock log channel included; swap in Email/Slack/Discord)
     and writes delivery back to Convex.
  2. *Overdue reminders* — a daily scheduled workflow fetches overdue
     loans from a signed Convex HTTP endpoint, reminds each borrower, and
     writes reminder status back.
  - Recent automation activity is visible on each loan in the UI.

## Architecture

```
Browser ── Clerk (auth, JWT template "convex") ──► Convex (data + rules)
   │                                                    │  ▲
   └────────────── Next.js App Router UI ───────────────┘  │
                                                           │ signed HTTP
Convex mutation ──scheduler──► internal action ──HMAC webhook──► n8n
n8n (daily) ──signed GET /overdue-loans──► Convex HTTP action
n8n ──signed POST /reminder-writeback, /automation-event──► Convex
```

- `app/` — Next.js UI (`app/components/Board.tsx` is the board;
  `Providers.tsx` wires Clerk + Convex and degrades gracefully to setup
  instructions when env vars are missing).
- `convex/schema.ts` — `users`, `tools`, `requests`, `automationEvents`.
- `convex/tools.ts`, `convex/requests.ts`, `convex/users.ts` — queries and
  mutations with server-side authorisation.
- `convex/webhooks.ts` — Convex → n8n notifications (HMAC-signed, retried).
- `convex/http.ts` — n8n → Convex endpoints (signature-verified).
- `convex/lib/hmac.ts` — WebCrypto HMAC-SHA256 sign/verify.
- `n8n/` — exported workflow JSON (no secrets): request notifications,
  overdue reminders, and a shared error-handler workflow.
- `docker-compose.yml` — self-hosted n8n.

## Local setup

Prerequisites: Node 20+, Docker (for n8n), a free Clerk account and a free
Convex account.

1. **Install**
   ```bash
   npm install
   cp .env.example .env.local
   ```
2. **Clerk** — create an application at dashboard.clerk.com, copy the
   publishable/secret keys into `.env.local`. Then **JWT Templates → New →
   Convex preset**, name it `convex`, and add `email` and `name` claims so
   profiles and reminder emails can be populated. Note your Frontend API
   URL (e.g. `https://your-app.clerk.accounts.dev`).
3. **Convex**
   ```bash
   npx convex dev        # creates a deployment, writes NEXT_PUBLIC_CONVEX_URL
   ```
   In the Convex dashboard (Settings → Environment Variables) set:
   - `CLERK_JWT_ISSUER_DOMAIN` — your Clerk Frontend API URL
   - `ADMIN_CLERK_USER_IDS` — comma-separated Clerk user IDs for admins
     (find yours in Clerk → Users after first sign-in)
   - `N8N_REQUEST_WEBHOOK_URL` — e.g. `http://localhost:5678/webhook/lendloop-request`
     (use a tunnel such as ngrok if Convex cloud must reach local n8n)
   - `N8N_WEBHOOK_SECRET` — a long random string (shared with n8n)
4. **Seed demo data** (optional): `npx convex run seed:seedDemo`
5. **Run the app**: `npm run dev` → http://localhost:3000
6. **n8n**
   ```bash
   cp .env.example .env   # set N8N_ENCRYPTION_KEY, LENDLOOP_WEBHOOK_SECRET
                          # (same value as in Convex), CONVEX_SITE_URL
                          # (https://<deployment>.convex.site)
   docker compose up -d   # http://localhost:5678
   ```
   In n8n: **Workflows → Import from File** for each JSON in `n8n/`,
   set the two main workflows' **Error Workflow** setting to
   *LendLoop — Error handler*, then activate them. The webhook workflow
   listens on `POST /webhook/lendloop-request`.

### Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY` | `.env.local` | Clerk frontend key |
| `CLERK_SECRET_KEY` | `.env.local` | Clerk backend key |
| `NEXT_PUBLIC_CONVEX_URL` | `.env.local` (set by `convex dev`) | Convex deployment URL |
| `CLERK_JWT_ISSUER_DOMAIN` | Convex dashboard | Clerk issuer for JWT verification |
| `ADMIN_CLERK_USER_IDS` | Convex dashboard | Admin allow-list (Clerk user IDs) |
| `N8N_REQUEST_WEBHOOK_URL` | Convex dashboard | n8n webhook for request events |
| `N8N_WEBHOOK_SECRET` | Convex dashboard | Shared HMAC secret |
| `LENDLOOP_WEBHOOK_SECRET` | n8n env | Same secret, n8n side |
| `CONVEX_SITE_URL` | n8n env | `https://<deployment>.convex.site` |
| `N8N_ENCRYPTION_KEY` | `.env` (compose) | n8n credential encryption |

## Security & data-minimisation decisions

- **Authorisation lives in Convex.** Every protected query/mutation
  resolves the Clerk identity server-side and checks ownership/role;
  the UI hiding a button is never the security boundary. Admin is granted
  only via the `ADMIN_CLERK_USER_IDS` env allow-list, so no client input
  can elevate privileges.
- **Public data is minimal.** Signed-out visitors receive tool name +
  category only — no owner names, emails, condition, or descriptions.
- **Webhook payloads are minimal.** Convex → n8n messages carry IDs,
  status, and dates only. n8n fetches contact details through signed
  endpoints only when it needs them, and the overdue endpoint returns
  just borrower name/email, tool name, and due date.
- **HMAC both directions.** Convex signs webhook bodies; n8n verifies
  with a constant-time compare before acting. n8n signs its GET (with a
  5-minute timestamp window against replay) and its write-back POSTs;
  Convex verifies before reading or writing anything. Unsigned requests
  get `401`.
- **Secrets stay in env/credentials.** The shared secret exists only in
  Convex env vars and n8n env/credentials — never in code or in the
  exported workflow JSON in this repo.
- **Idempotent write-backs.** Reminder and delivery write-backs carry an
  idempotency key; Convex checks the audit log before applying, so n8n
  retries (3 attempts with backoff on HTTP nodes; 3 attempts in the
  Convex webhook action) cannot double-count reminders or duplicate
  events.
- **Failures are visible.** Every automation outcome is written to the
  `automationEvents` audit log and shown on the loan in the UI; both n8n
  workflows point at a shared error-handler workflow for alerting.
- **Soft deletes.** Removed listings keep loan history auditable; a tool
  with an active loan cannot be removed.
- **Profile data from JWT claims only.** Name/email are taken from the
  verified Clerk token, never from client arguments.

## What would change in production

- Replace mock notification nodes with real Email/Slack/Discord nodes and
  n8n credentials; add bounce/complaint handling.
- Move n8n behind HTTPS with a real `WEBHOOK_URL`, restrict its editor
  access, back up its volume, and store the HMAC secret in a secrets
  manager with rotation.
- Add rate limiting / abuse controls on request creation, image uploads
  with moderation, and pagination once listings grow beyond a street.
- Add deposits/identity verification and a dispute flow before handling
  high-value tools; add GDPR-style export/delete for user data.
- Observability: ship Convex logs + n8n execution failures to an alerting
  channel; dashboard overdue-loan and reminder metrics.
- CI: typecheck/build on PRs, `convex deploy` + Vercel deploy on merge,
  and staging deployments with separate Clerk/Convex/n8n instances.

## Scripts

```bash
npm run dev          # Next.js dev server
npm run build        # production build
npm run typecheck    # tsc --noEmit
npm run convex:dev   # Convex dev deployment + codegen
```
