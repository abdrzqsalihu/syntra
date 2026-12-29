import "server-only";
import { headers } from "next/headers";

import type { Currency } from "./plans";

/**
 * Which currency a visitor is shown and charged in, decided on the server for
 * every request from Vercel's geolocation header (x-vercel-ip-country, an
 * ISO 3166-1 alpha-2 code set by Vercel's edge; a client can't supply it in
 * production). Nigeria is NGN; every other country, and a missing or unknown
 * header (local development, a non-Vercel host), is USD.
 *
 * Reading headers() makes every page that calls this dynamically rendered,
 * so one visitor's currency is never cached and served to another. Nothing
 * is stored in the browser.
 */

export function currencyForCountry(country: string | null | undefined): Currency {
  return country?.trim().toUpperCase() === "NG" ? "NGN" : "USD";
}

export async function requestCountry(): Promise<string | null> {
  const h = await headers();
  const c = h.get("x-vercel-ip-country")?.trim().toUpperCase();
  return c && /^[A-Z]{2}$/.test(c) ? c : null;
}

export async function requestCurrency(): Promise<Currency> {
  return currencyForCountry(await requestCountry());
}
