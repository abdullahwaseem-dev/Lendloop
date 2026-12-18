"use client";

import { SignInButton, SignedIn, SignedOut, UserButton } from "@clerk/nextjs";
import { useMutation, useQuery } from "convex/react";
import { useEffect, useState } from "react";
import { api } from "../../convex/_generated/api";
import type { Id } from "../../convex/_generated/dataModel";
import { CATEGORIES } from "../../convex/schema";

function useActionError() {
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<unknown>) => {
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Something went wrong.");
    }
  };
  return { error, run };
}

function PublicBoard() {
  const tools = useQuery(api.tools.publicTools);
  return (
    <section>
      <h2>Available to borrow</h2>
      {tools === undefined && <p className="muted">Loading tools…</p>}
      {tools?.length === 0 && (
        <p className="muted">
          Nothing listed yet — sign in and be the first to lend something.
        </p>
      )}
      <div className="grid">
        {tools?.map((tool) => (
          <div className="card" key={tool._id}>
            <strong>{tool.name}</strong>{" "}
            <span className="badge">{tool.category}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function BorrowForm({ toolId }: { toolId: Id<"tools"> }) {
  const createRequest = useMutation(api.requests.createRequest);
  const { error, run } = useActionError();
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [sent, setSent] = useState(false);
  if (sent) return <p className="muted">Request sent — the owner will be notified.</p>;
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void run(async () => {
          await createRequest({ toolId, startDate, endDate });
          setSent(true);
        });
      }}
    >
      <div className="row">
        <label>
          From
          <input type="date" required value={startDate} onChange={(e) => setStartDate(e.target.value)} />
        </label>
        <label>
          To
          <input type="date" required value={endDate} onChange={(e) => setEndDate(e.target.value)} />
        </label>
        <button type="submit">Request to borrow</button>
      </div>
      {error && <p className="error">{error}</p>}
    </form>
  );
}

function SignedInBoard() {
  const ensureUser = useMutation(api.users.ensureCurrentUser);
  const me = useQuery(api.users.me);
  const [category, setCategory] = useState<string>("");
  const tools = useQuery(api.tools.listTools, {
    category: category || undefined,
  });
  const myListings = useQuery(api.tools.myListings);
  const myRequests = useQuery(api.requests.myRequests);
  const incoming = useQuery(api.requests.incomingRequests);
  const createTool = useMutation(api.tools.createTool);
  const removeTool = useMutation(api.tools.removeTool);
  const decide = useMutation(api.requests.decideRequest);
  const markReturned = useMutation(api.requests.markReturned);
  const cancel = useMutation(api.requests.cancelRequest);
  const { error, run } = useActionError();
  const [form, setForm] = useState({
    name: "",
    category: CATEGORIES[0] as string,
    condition: "",
    description: "",
  });

  useEffect(() => {
    void ensureUser({});
  }, [ensureUser]);

  return (
    <>
      {error && <p className="error">{error}</p>}

      <section>
        <h2>All tools</h2>
        <label>
          Filter by category
          <select value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </select>
        </label>
        <div className="grid">
          {tools?.map((tool) => (
            <div className="card" key={tool._id}>
              <strong>{tool.name}</strong>{" "}
              <span className="badge">{tool.category}</span>{" "}
              <span className={tool.status === "available" ? "badge" : "badge muted"}>
                {tool.status === "available" ? "Available" : "On loan"}
              </span>
              <p className="muted">
                {tool.condition} · lent by {tool.ownerName}
                {tool.ownerTrusted ? " · ★ Trusted Lender" : ""}
              </p>
              <p>{tool.description}</p>
              {!tool.isMine && tool.status === "available" && (
                <BorrowForm toolId={tool._id} />
              )}
              {tool.isMine && <p className="muted">Your listing</p>}
            </div>
          ))}
        </div>
      </section>

      <section>
        <h2>List a tool</h2>
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await createTool(form);
              setForm({ name: "", category: CATEGORIES[0], condition: "", description: "" });
            });
          }}
        >
          <label>Name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></label>
          <label>
            Category
            <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
              {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </label>
          <label>Condition<input required value={form.condition} onChange={(e) => setForm({ ...form, condition: e.target.value })} /></label>
          <label>Description<textarea required value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} /></label>
          <button type="submit">List tool</button>
        </form>
      </section>

      <section>
        <h2>My listings</h2>
        {myListings?.length === 0 && <p className="muted">You have not listed anything yet.</p>}
        {myListings?.map((tool) => (
          <div className="card row" key={tool._id}>
            <span><strong>{tool.name}</strong> <span className="badge muted">{tool.status}</span></span>
            <button className="danger" onClick={() => void run(() => removeTool({ toolId: tool._id }))}>
              Remove
            </button>
          </div>
        ))}
      </section>

      <section>
        <h2>Incoming requests</h2>
        {incoming?.length === 0 && <p className="muted">No one has asked to borrow your tools yet.</p>}
        {incoming?.map((r) => (
          <div className="card" key={r._id}>
            <strong>{r.toolName}</strong> — {r.borrowerName} wants it {r.startDate} → {r.endDate}{" "}
            <span className="badge muted">{r.status}</span>
            <div className="row" style={{ marginTop: "0.6rem" }}>
              {r.status === "pending" && (
                <>
                  <button onClick={() => void run(() => decide({ requestId: r._id, decision: "approved" }))}>Approve</button>
                  <button className="secondary" onClick={() => void run(() => decide({ requestId: r._id, decision: "declined" }))}>Decline</button>
                </>
              )}
              {r.status === "approved" && (
                <button onClick={() => void run(() => markReturned({ requestId: r._id }))}>Mark returned</button>
              )}
            </div>
            <AutomationActivity requestId={r._id} />
          </div>
        ))}
      </section>

      <section>
        <h2>My requests</h2>
        {myRequests?.length === 0 && <p className="muted">You have not requested anything yet.</p>}
        {myRequests?.map((r) => (
          <div className="card" key={r._id}>
            <strong>{r.toolName}</strong> from {r.ownerName}, {r.startDate} → {r.endDate}{" "}
            <span className="badge muted">{r.status}</span>
            {r.reminderCount > 0 && (
              <span className="muted"> · {r.reminderCount} overdue reminder(s) sent</span>
            )}
            <div className="row" style={{ marginTop: "0.6rem" }}>
              {r.status === "pending" && (
                <button className="secondary" onClick={() => void run(() => cancel({ requestId: r._id }))}>Cancel request</button>
              )}
              {r.status === "approved" && (
                <button onClick={() => void run(() => markReturned({ requestId: r._id }))}>Mark returned</button>
              )}
            </div>
            <AutomationActivity requestId={r._id} />
          </div>
        ))}
      </section>

      {me?.role === "admin" && <AdminPanel />}
    </>
  );
}

function AutomationActivity({ requestId }: { requestId: Id<"requests"> }) {
  const [open, setOpen] = useState(false);
  const events = useQuery(
    api.automation.activityForRequest,
    open ? { requestId } : "skip",
  );
  return (
    <div style={{ marginTop: "0.6rem" }}>
      <button className="secondary" onClick={() => setOpen(!open)}>
        {open ? "Hide" : "Show"} automation activity
      </button>
      {open && (
        <ul className="muted">
          {events?.length === 0 && <li>No automation events yet.</li>}
          {events?.map((e) => (
            <li key={e._id}>
              {new Date(e.createdAt).toLocaleString()} — {e.type}: {e.detail} ({e.status})
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AdminPanel() {
  const loans = useQuery(api.requests.allLoans);
  const users = useQuery(api.users.listUsers);
  const adminRemove = useMutation(api.tools.adminRemoveTool);
  const setTrusted = useMutation(api.users.setTrustedLender);
  const tools = useQuery(api.tools.listTools, {});
  const { error, run } = useActionError();
  return (
    <section>
      <h2>Admin</h2>
      {error && <p className="error">{error}</p>}
      <h3>All loans</h3>
      {loans?.map((r) => (
        <div className="card" key={r._id}>
          <strong>{r.toolName}</strong>: {r.borrowerName} ← {r.ownerName},{" "}
          {r.startDate} → {r.endDate} <span className="badge muted">{r.status}</span>
        </div>
      ))}
      <h3>Listings (moderation)</h3>
      {tools?.map((tool) => (
        <div className="card row" key={tool._id}>
          <span>{tool.name} — {tool.ownerName}</span>
          <button className="danger" onClick={() => void run(() => adminRemove({ toolId: tool._id }))}>
            Remove listing
          </button>
        </div>
      ))}
      <h3>Trusted lenders</h3>
      {users?.map((u) => (
        <div className="card row" key={u._id}>
          <span>{u.name} ({u.role}){u.trustedLender ? " ★" : ""}</span>
          <button
            className="secondary"
            onClick={() => void run(() => setTrusted({ userId: u._id, trusted: !u.trustedLender }))}
          >
            {u.trustedLender ? "Remove trusted badge" : "Mark Trusted Lender"}
          </button>
        </div>
      ))}
    </section>
  );
}

export default function Board() {
  return (
    <>
      <header className="hero">
        <div>
          <h1>LendLoop</h1>
          <p className="tagline">
            Borrow the drill, skip the hardware store — tools shared between neighbours.
          </p>
        </div>
        <div>
          <SignedOut>
            <SignInButton mode="modal">
              <button>Sign in to lend or borrow</button>
            </SignInButton>
          </SignedOut>
          <SignedIn>
            <UserButton />
          </SignedIn>
        </div>
      </header>
      <SignedOut>
        <PublicBoard />
      </SignedOut>
      <SignedIn>
        <SignedInBoard />
      </SignedIn>
    </>
  );
}
