import { auth } from "@clerk/nextjs/server";

import { pricingCatalog } from "@/lib/billing/catalog";
import { requestCurrency } from "@/lib/billing/currency";

import Pricing from "./Pricing";

/**
 * Reads the plan catalog, the visitor's currency (from this request's
 * country, so the page is rendered per request and never cached across
 * visitors) and sign-in state on the server, so prices and buttons are in
 * the first HTML.
 */
export default async function PricingSection({ headingLevel = 2 }: { headingLevel?: 1 | 2 }) {
  const [{ userId }, currency] = await Promise.all([auth(), requestCurrency()]);
  return <Pricing catalog={pricingCatalog(currency)} signedIn={!!userId} headingLevel={headingLevel} />;
}
