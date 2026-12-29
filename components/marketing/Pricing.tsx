"use client";

import { ArrowRight, Check, Minus } from "lucide-react";
import Link from "next/link";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useState } from "react";

import type { PricingCatalog } from "@/lib/billing/catalog";
import { formatMoney, monthlyEquivalent, type Currency, type PlanId } from "@/lib/billing/plans";
import { cn } from "@/lib/utils";

import { EASE } from "./motion";

type Interval = "month" | "year";

/** Where each plan's button goes. Checkout itself lives in the app, where the plan's owner is known. */
function ctaFor(id: PlanId, interval: Interval, signedIn: boolean, trialOpen: boolean, days: number) {
  const inApp = id === "free" ? "/dashboard" : `/settings?upgrade=${id}&interval=${interval}#billing`;
  const href = signedIn ? inApp : id === "free" ? "/sign-up" : `/sign-up?redirect_url=${encodeURIComponent(inApp)}`;
  const label =
    id === "free" ? (signedIn ? "Open Syntra" : "Start free") : id === "pro" ? (!signedIn && trialOpen ? `Start your ${days}-day trial` : "Choose Pro") : "Set up Team";
  return { href, label };
}

function Price({ plan, interval, currency, prepaid }: { plan: PricingCatalog["plans"][number]; interval: Interval; currency: Currency; prepaid: boolean }) {
  const reduce = useReducedMotion();
  const money = (n: number) => formatMoney(n, currency);
  const amount = plan.prices ? plan.prices[interval] : 0;
  const seat = plan.perSeat ? ", per seat" : "";
  const perSeat = plan.perSeat ? " per seat" : "";
  const equivalent = plan.prices ? `${money(monthlyEquivalent(plan.prices.year, "year", currency))}/month equivalent${perSeat}` : "";
  const billed = !plan.prices
    ? "No card needed"
    : prepaid
      ? interval === "year"
        ? `${equivalent} · Paid once for 12 months, no auto-renewal`
        : `Paid a month at a time${seat}, no auto-renewal`
      : interval === "year"
        ? `${equivalent} · Billed ${money(plan.prices.year)} yearly`
        : `Billed monthly${seat}`;
  return (
    <div className="mt-6">
      <div className="flex items-baseline gap-1.5">
        <span className="relative inline-flex h-[44px] overflow-hidden text-[40px] font-medium leading-none tracking-[-0.04em] tabular-nums text-content">
          <AnimatePresence mode="popLayout" initial={false}>
            <motion.span
              key={`${plan.id}-${amount}`}
              initial={reduce ? { opacity: 0 } : { y: 18, opacity: 0 }}
              animate={{ y: 0, opacity: 1 }}
              exit={reduce ? { opacity: 0 } : { y: -18, opacity: 0 }}
              transition={{ duration: reduce ? 0.12 : 0.32, ease: EASE.out }}
            >
              {money(amount)}
            </motion.span>
          </AnimatePresence>
        </span>
        <span className="mk-label">{plan.prices ? (plan.perSeat ? `per seat / ${interval}` : `/ ${interval}`) : "forever"}</span>
      </div>
      <p className="mk-label mt-2 tabular-nums">{billed}</p>
    </div>
  );
}

function Cell({ value }: { value: string | boolean }) {
  if (value === true) return <Check className="h-4 w-4 text-content" aria-label="Included" />;
  if (value === false) return <Minus className="h-4 w-4 text-content-3/70" aria-label="Not included" />;
  return <span className="tabular-nums">{value}</span>;
}

/**
 * Plans and prices, built from the same config the server enforces
 * (lib/billing/catalog.ts). One ruled frame holds the three plans so they
 * read as a comparison, not three floating offers; the full table and the
 * billing questions follow. On small screens the table becomes one plan at
 * a time.
 */
export default function Pricing({ catalog, signedIn, headingLevel = 2 }: { catalog: PricingCatalog; signedIn: boolean; headingLevel?: 1 | 2 }) {
  const [interval, setBilling] = useState<Interval>("year");
  const [mobilePlan, setMobilePlan] = useState<PlanId>("pro");
  const { trial, currency } = catalog;
  const prepaid = catalog.collection === "prepaid";

  const faqs: { q: string; a: string }[] = [
    {
      q: "What counts as a seat on Team?",
      a: "Every member of the workspace, the owner included, and every pending invitation. People who join a meeting by link are guests and never take a seat. You choose the seat count at checkout and can change it later." +
        (prepaid
          ? " Seats added part-way through a paid period cost only the days that are left; to pay for fewer seats, renew with fewer."
          : " Bachs prorates the difference."),
    },
    ...(trial.open
      ? [
          {
            q: "How does the trial work?",
            a: `New accounts get ${trial.days} days of Pro with no card: calendar integration, export, bigger calls, and ${trial.recordingHours} hours of recording in total. A workspace you own can have up to ${trial.workspaceMembers} members during the trial. When it ends you're on Free automatically. Nothing is charged and nothing is deleted.`,
          },
        ]
      : []),
    {
      q: "What happens when I reach a limit?",
      a: "Meetings keep working. Syntra tells you which limit you've reached and what would lift it: a new recording won't start once the month's hours are used, a call stops admitting people at its size limit, and invitations stop when a workspace is full.",
    },
    {
      q: "Can I cancel or downgrade?",
      a: "Yes, at any time from Settings. Your plan stays active until the end of the period you've paid for, then moves to Free. Recordings older than Free keeps are held for another 30 days before they're removed, so there's time to download them.",
    },
    prepaid
      ? {
          q: "How do naira payments work?",
          a: `You pay once, by card or bank transfer, for one month or twelve (about ${catalog.yearlySavingPct}% less a month). Nothing renews or charges by itself: we email you three days before the period ends, and paying again adds the new period after the current one. If you don't renew, the plan moves to Free and nothing is deleted.`,
        }
      : {
          q: "Monthly or yearly?",
          a: `Yearly is billed up front at the lower rate, about ${catalog.yearlySavingPct}% less than paying monthly. You can switch between them later; the change applies from your next renewal.`,
        },
    {
      q: "Who handles payment?",
      a: prepaid
        ? "Bachs, our payment provider, takes naira payments by Nigerian card or bank transfer. Prices are in naira and are what you pay at checkout. Bachs emails the receipt."
        : "Bachs, our payment provider, takes the card payment and renews it automatically. Prices are in US dollars; your bank may add a fee for paying in dollars. Your card, invoices and cancellation are in the billing portal, linked from Settings.",
    },
  ];

  const Heading = headingLevel === 1 ? "h1" : "h2";

  return (
    <section id="pricing" className="scroll-mt-24 px-5 pb-20 pt-16 sm:pb-24 sm:pt-20 lg:pb-28 lg:pt-24">
      <div className="mx-auto max-w-[1320px] 2xl:max-w-[1440px]">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <Heading className="mk-h2 max-w-[34ch] text-content">
            Start free, upgrade when meetings become the work.{" "}
            <span className="text-content-3">Three plans, one product. The limits here are the ones Syntra enforces.</span>
          </Heading>
          <div role="radiogroup" aria-label="Billing period" className="inline-flex shrink-0 self-start rounded-[12px] border border-[rgb(var(--mk-line)/0.1)] bg-[rgb(var(--mk-card))] p-1 lg:self-auto">
            {(["month", "year"] as const).map((i) => (
              <button
                key={i}
                type="button"
                role="radio"
                aria-checked={interval === i}
                onClick={() => setBilling(i)}
                className={cn(
                  "relative inline-flex h-9 items-center gap-2 rounded-[9px] px-4 text-[14px] font-medium transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60",
                  interval === i ? "text-content" : "text-content-3 hover:text-content"
                )}
              >
                {interval === i && (
                  <motion.span layoutId="pricing-interval" className="absolute inset-0 -z-0 rounded-[9px] bg-[rgb(var(--mk-line)/0.08)]" transition={{ duration: 0.3, ease: EASE.out }} />
                )}
                <span className="relative">{i === "month" ? "Monthly" : "Yearly"}</span>
                {i === "year" && <span className="relative text-[12px] tabular-nums text-content-3">−{catalog.yearlySavingPct}%</span>}
              </button>
            ))}
          </div>
        </div>

        {(!catalog.checkoutOpen || trial.open) && (
          <p className="mk-body mt-5 max-w-[70ch]">
            {trial.open && <>New accounts start with {trial.days} days of Pro, no card needed. </>}
            {!catalog.checkoutOpen && <>Paid plans open here soon. Everything on Free works today, and your account upgrades in place when checkout opens.</>}
          </p>
        )}

        {/* the three plans, in one ruled frame */}
        <div className="mt-8 grid grid-cols-1 overflow-hidden rounded-[20px] border border-[rgb(var(--mk-line)/0.09)] bg-[rgb(var(--mk-card))] sm:mt-10 lg:grid-cols-3">
          {catalog.plans.map((plan, i) => {
            const cta = ctaFor(plan.id, interval, signedIn, trial.open, trial.days);
            const primary = plan.id === "pro";
            return (
              <div
                key={plan.id}
                className={cn(
                  "flex flex-col p-6 sm:p-8",
                  i > 0 && "border-t border-[rgb(var(--mk-line)/0.08)] lg:border-l lg:border-t-0",
                  primary && "bg-[rgb(var(--mk-line)/0.025)]"
                )}
              >
                <div className="flex items-center justify-between gap-3">
                  <h3 className="mk-h3 text-content">{plan.name}</h3>
                  {plan.perSeat && <span className="mk-label">Per seat</span>}
                </div>
                <p className="mk-body mt-1.5 max-w-[34ch] lg:min-h-[3.1em]">{plan.tagline}</p>
                <Price plan={plan} interval={interval} currency={currency} prepaid={prepaid} />
                <Link
                  href={cta.href}
                  className={cn(
                    "group mt-6 inline-flex h-11 items-center justify-center gap-2 rounded-[12px] px-5 text-[15px] font-medium transition-[filter,background-color,border-color,transform] duration-200 active:translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 focus-visible:ring-offset-2 focus-visible:ring-offset-canvas",
                    primary
                      ? "mk-btn-primary text-white"
                      : "border border-[rgb(var(--mk-line)/0.14)] text-content hover:border-[rgb(var(--mk-line)/0.22)] hover:bg-[rgb(var(--mk-frame))]"
                  )}
                >
                  {cta.label}
                  <ArrowRight className="h-4 w-4 transition-transform duration-200 ease-enter group-hover:translate-x-0.5" aria-hidden />
                </Link>
                <ul className="mt-7 flex flex-col gap-3">
                  {plan.highlights.map((h) => (
                    <li key={h} className="flex gap-3 text-[14px] leading-[1.5] text-content-2">
                      <Check className="mt-[3px] h-4 w-4 shrink-0 text-content-3" aria-hidden />
                      {h}
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>

        {/* the full comparison */}
        <div className="mt-14 sm:mt-20">
          <h3 className="mk-h3 text-content">Compare the plans</h3>
          <p className="mk-body mt-1.5">Everything a plan changes. The rest of Syntra is the same on all three.</p>

          <div role="tablist" aria-label="Plan" className="mt-5 flex gap-1 md:hidden">
            {catalog.plans.map((p) => (
              <button
                key={p.id}
                role="tab"
                aria-selected={mobilePlan === p.id}
                onClick={() => setMobilePlan(p.id)}
                className={cn(
                  "h-9 flex-1 rounded-[9px] text-[14px] font-medium transition-colors",
                  mobilePlan === p.id ? "bg-[rgb(var(--mk-line)/0.08)] text-content" : "text-content-3"
                )}
              >
                {p.name}
              </button>
            ))}
          </div>
          <dl className="mt-3 divide-y divide-[rgb(var(--mk-line)/0.07)] border-y border-[rgb(var(--mk-line)/0.07)] md:hidden">
            {catalog.rows.map((r) => (
              <div key={r.label} className="flex items-start justify-between gap-4 py-3.5 text-[14px]">
                <dt className="text-content-2">
                  {r.label}
                  {r.hint && <span className="block text-[12.5px] text-content-3">{r.hint}</span>}
                </dt>
                <dd className="max-w-[50%] text-right text-content">
                  <Cell value={r.values[mobilePlan]} />
                </dd>
              </div>
            ))}
          </dl>

          <table className="mt-6 hidden w-full border-collapse text-left text-[14px] md:table">
            <thead>
              <tr className="border-b border-[rgb(var(--mk-line)/0.1)]">
                <th scope="col" className="w-[34%] py-3 pr-4 font-medium text-content-3">
                  <span className="sr-only">Feature</span>
                </th>
                {catalog.plans.map((p) => (
                  <th key={p.id} scope="col" className="py-3 pr-4 font-medium text-content">
                    {p.name}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[rgb(var(--mk-line)/0.07)]">
              {catalog.rows.map((r) => (
                <tr key={r.label}>
                  <th scope="row" className="py-3.5 pr-4 align-top font-normal text-content-2">
                    {r.label}
                    {r.hint && <span className="block text-[12.5px] text-content-3">{r.hint}</span>}
                  </th>
                  {catalog.plans.map((p) => (
                    <td key={p.id} className="py-3.5 pr-4 align-top text-content">
                      <Cell value={r.values[p.id]} />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        {/* billing questions */}
        <div className="mt-14 grid grid-cols-1 gap-x-16 sm:mt-20 lg:grid-cols-12">
          <div className="lg:col-span-4">
            <h3 className="mk-h3 text-content">Billing questions</h3>
            <p className="mk-body mt-1.5 max-w-[32ch]">
              Anything else: <a className="underline decoration-[rgb(var(--mk-line)/0.3)] underline-offset-4 hover:text-content" href="/terms">Terms</a> and{" "}
              <a className="underline decoration-[rgb(var(--mk-line)/0.3)] underline-offset-4 hover:text-content" href="/privacy">Privacy</a>.
            </p>
          </div>
          <div className="mt-6 divide-y divide-[rgb(var(--mk-line)/0.07)] border-y border-[rgb(var(--mk-line)/0.07)] lg:col-span-8 lg:mt-0">
            {faqs.map((f) => (
              <details key={f.q} className="group py-1">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 rounded-lg py-3.5 text-[15px] font-medium text-content focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand/60 [&::-webkit-details-marker]:hidden">
                  {f.q}
                  <span aria-hidden className="relative h-3 w-3 shrink-0 text-content-3">
                    <span className="absolute left-0 top-1/2 h-px w-3 -translate-y-1/2 bg-current" />
                    <span className="absolute left-1/2 top-0 h-3 w-px -translate-x-1/2 bg-current transition-transform duration-200 group-open:scale-y-0" />
                  </span>
                </summary>
                <p className="mk-body max-w-[68ch] pb-4">{f.a}</p>
              </details>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
