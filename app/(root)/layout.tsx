import React, { ReactNode } from "react";

// The Stream client now lives closer to where it's needed: (home)/layout.tsx
// wraps the dashboard pages (always a signed-in Clerk user), and
// meeting/[id]/page.tsx creates its own client, since it also has to support
// an anonymous guest identity that this layout has no way to pass down.
export default function RootLayout({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
