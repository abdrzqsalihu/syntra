import type { Metadata } from "next";
import Link from "next/link";

import { AdminNav } from "@/components/admin/AdminControls";
import type { ReactNode } from "react";

import { requirePlatformAdmin } from "@/lib/admin";

export const metadata: Metadata = {
  title: "Admin",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

/** Syntra staff only (ADMIN_USER_IDS). Everyone else gets a 404 from requirePlatformAdmin. */
export default async function AdminLayout({ children }: { children: ReactNode }) {
  await requirePlatformAdmin();
  return (
    <div className="min-h-dvh bg-canvas text-content">
      <header className="sticky top-0 z-10 border-b border-hairline bg-canvas/95 backdrop-blur">
        <div className="mx-auto flex max-w-[1280px] flex-wrap items-center gap-x-6 gap-y-2 px-5 py-3">
          <span className="text-[14px] font-bold">Syntra admin</span>
          <Link href="/dashboard" className="ml-auto text-[12.5px] text-content-3 hover:text-content sm:order-last">
            Back to app
          </Link>
          <div className="w-full min-w-0 sm:w-auto">
            <AdminNav />
          </div>
        </div>
      </header>
      <main className="mx-auto flex max-w-[1280px] flex-col gap-4 px-5 py-6">{children}</main>
    </div>
  );
}
