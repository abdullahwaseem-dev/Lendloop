import Board from "./components/Board";

const configured = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY &&
    process.env.NEXT_PUBLIC_CONVEX_URL,
);

export default function Home() {
  if (configured) {
    return (
      <main>
        <Board />
      </main>
    );
  }

  // Fresh-clone state: explain setup instead of crashing. Once Clerk and
  // Convex env vars are present (see README / .env.example) the live board
  // replaces this automatically.
  return (
    <main>
      <header className="hero">
        <div>
          <h1>LendLoop</h1>
          <p className="tagline">
            Borrow the drill, skip the hardware store — tools shared between
            neighbours.
          </p>
        </div>
      </header>
      <div className="notice">
        <strong>Setup needed.</strong> Copy <code>.env.example</code> to{" "}
        <code>.env.local</code>, add your Clerk keys, run{" "}
        <code>npx convex dev</code> to create a Convex deployment, then{" "}
        <code>npm run dev</code>. Full instructions are in the README.
      </div>
      <h2>How it works</h2>
      <p>
        Neighbours list tools they own; signed-in members request them for a
        date range; owners approve or decline; loans are marked returned when
        the tool comes back. n8n workflows notify owners about new requests
        and remind borrowers about overdue loans — every message is
        HMAC-signed and logged.
      </p>
    </main>
  );
}
