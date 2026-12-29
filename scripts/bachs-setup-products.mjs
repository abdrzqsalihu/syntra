// Creates Syntra's four USD subscription products in Bachs and prints the
// env lines to paste into Vercel. Run once per environment (sandbox, then
// live), with that environment's key:
//
//   BACHS_API_KEY=sk_sandbox_... pnpm billing:setup-products
//
// Idempotent: an existing product is reused only if its Syntra metadata,
// currency, billing interval and amount all match below. A product with an
// old price is never reused: a new one is created and the old one is listed
// so you can archive it in the Bachs dashboard. Creation uses an
// Idempotency-Key that includes the amount.
// Prices must match lib/billing/plans.ts (PRICES.USD); change both together.
import { Bachs } from "@bachs/sdk";

const key = process.env.BACHS_API_KEY;
if (!key) {
  console.error("Set BACHS_API_KEY (sk_sandbox_... or sk_live_...) first.");
  process.exit(1);
}

// USD amounts charged per billing period (plans.ts PRICES.USD; Team per seat).
const PRODUCTS = [
  { env: "BACHS_PRODUCT_PRO_MONTH", name: "Syntra Pro (monthly)", amount: "7.99", interval: "month", plan: "pro" },
  { env: "BACHS_PRODUCT_PRO_YEAR", name: "Syntra Pro (yearly)", amount: "79.99", interval: "year", plan: "pro" },
  { env: "BACHS_PRODUCT_TEAM_MONTH", name: "Syntra Team seat (monthly)", amount: "5.99", interval: "month", plan: "team" },
  { env: "BACHS_PRODUCT_TEAM_YEAR", name: "Syntra Team seat (yearly)", amount: "59.99", interval: "year", plan: "team" },
];

const cents = (v) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : Math.round(Number(v) * 100));
/** Why an existing product can't be reused for this spec, or null if it matches. */
function mismatch(product, spec) {
  const price = product.price ?? {};
  if (String(price.currency ?? "").toUpperCase() !== "USD") return `currency ${price.currency ?? "unknown"}`;
  if (price.price_type && price.price_type !== "fixed") return `price type ${price.price_type}`;
  const amount = cents(price.amount);
  if (amount === null) return "amount unreadable";
  if (amount !== cents(spec.amount)) return `amount ${price.amount} (expected ${spec.amount})`;
  const cycle = product.billing_cycle;
  if (!cycle || cycle.interval !== spec.interval || (cycle.frequency ?? 1) !== 1) return `billing cycle ${cycle ? `${cycle.frequency ?? 1} ${cycle.interval}` : "none"}`;
  return null;
}

const bachs = new Bachs({ apiKey: key });
console.error(`Bachs environment: ${bachs.environment}`);

const existing = [];
for await (const p of bachs.products.listAll()) existing.push(p);

const lines = [];
const stale = [];
for (const p of PRODUCTS) {
  const candidates = existing.filter((e) => e.metadata?.syntra_env === p.env && !e.archived_at);
  const found = candidates.find((e) => mismatch(e, p) === null);
  for (const e of candidates) if (e !== found) stale.push(`${p.env}: ${e.id} "${e.name}" not reused (${mismatch(e, p)})`);
  if (found) {
    lines.push(`${p.env}=${found.id}`);
    continue;
  }
  const created = await bachs.products.create(
    {
      name: p.name,
      price: { currency: "USD", amount: p.amount },
      billing_cycle: { interval: p.interval, frequency: 1 },
      metadata: { syntra_env: p.env, syntra_plan: p.plan, syntra_interval: p.interval, syntra_amount: p.amount },
    },
    { idempotencyKey: `syntra-product-${p.env}-${p.amount}` }
  );
  lines.push(`${p.env}=${created.id}`);
}
if (stale.length) {
  console.error("\nExisting products that do not match the current prices (archive them in the Bachs dashboard):");
  for (const line of stale) console.error("  " + line);
}
console.log(lines.join("\n"));
