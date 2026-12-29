import { redirect } from "next/navigation";

/** Stable link for emails and notifications; billing lives on the settings page. */
export default function BillingRedirect() {
  redirect("/settings#billing");
}
