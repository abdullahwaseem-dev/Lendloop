"use client";

import { ClerkProvider, useAuth } from "@clerk/nextjs";
import { ConvexReactClient } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { useMemo, type ReactNode } from "react";

export const isConfigured = Boolean(
  process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY &&
    process.env.NEXT_PUBLIC_CONVEX_URL,
);

/**
 * Clerk + Convex providers. When env vars are missing (fresh clone before
 * setup) the app still renders with setup instructions instead of crashing.
 */
export default function Providers({ children }: { children: ReactNode }) {
  const convex = useMemo(
    () =>
      process.env.NEXT_PUBLIC_CONVEX_URL
        ? new ConvexReactClient(process.env.NEXT_PUBLIC_CONVEX_URL)
        : null,
    [],
  );

  if (!isConfigured || !convex) return <>{children}</>;

  return (
    <ClerkProvider
      publishableKey={process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY}
    >
      <ConvexProviderWithClerk client={convex} useAuth={useAuth}>
        {children}
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}
