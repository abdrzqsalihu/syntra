"use client";

import { useRouter } from "next/navigation";

import { ToastAction } from "@/components/ui/toast";

/** "See plans" on a plan-limit toast: to a workspace's billing, or your own. */
export function plansAction(href = "/settings?upgrade=pro#billing") {
  return <PlansAction href={href} />;
}

function PlansAction({ href }: { href: string }) {
  const router = useRouter();
  return (
    <ToastAction altText="See plans" onClick={() => router.push(href)}>
      See plans
    </ToastAction>
  );
}
