"use client";

import { ArrowRight, Check, CreditCard, Minus, Receipt } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import {
  addPrepaidSeats,
  cancelCheckout,
  cancelPlan,
  changeBillingInterval,
  changeTeamPlan,
  getBillingOverview,
  openBillingPortal,
  startCheckout,
  type BillingOverview,
} from "@/actions/billing.actions";
import { Panel, PanelHeader, Pill } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { formatMoney, monthlyEquivalent, PLANS } from "@/lib/billing/plans";
import { longDate } from "@/lib/format";
import { cn } from "@/lib/utils";

type Owner = { type: "user" } | { type: "workspace"; id: string };
type Interval = "month" | "year";

const hours = (s: number) => (s / 3600).toFixed(s < 36000 ? 1 : 0);
const keptFor = (d: number) => (d >= 365 && d % 365 === 0 ? (d === 365 ? "1 year" : `${d / 365} years`) : `${d} days`);

function minorToText(total: number | null, currency: string | null) {
  if (total === null || !currency) return "";
  try {
    return new Intl.NumberFormat(undefined, { style: "currency", currency }).format(total / 100);
  } catch {
    return `${(total / 100).toFixed(2)} ${currency}`;
  }
}

type Res<T> = { ok: true; data: T } | { ok: false; message: string };

function Meter({ label, used, of, unit }: { label: string; used: number; of: number; unit?: string }) {
  const pct = Math.min(100, Math.round((used / Math.max(1, of)) * 100));
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-[12.5px]">
        <span className="font-semibold text-content-2">{label}</span>
        <span className="font-mono tabular-nums text-content-3">
          {unit === "h" ? `${hours(used)} of ${hours(of)} h` : `${used} of ${of}`}
        </span>
      </div>
      <div
        role="meter"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={pct}
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-sunken ring-1 ring-inset ring-hairline"
      >
        <div className={cn("h-full rounded-full transition-[width] duration-500", pct >= 100 ? "bg-danger" : pct >= 80 ? "bg-warn" : "bg-brand")} style={{ width: `${pct}%` }} />
      </div>
      {pct >= 100 && <p className="mt-1.5 text-[12px] text-content-3">Limit reached for this period.</p>}
    </div>
  );
}

function IntervalToggle({ value, onChange, saving }: { value: Interval; onChange: (i: Interval) => void; saving: number }) {
  return (
    <div className="inline-flex rounded-full bg-sunken p-1 ring-1 ring-inset ring-hairline" role="radiogroup" aria-label="Billing period">
      {(["month", "year"] as const).map((i) => (
        <button
          key={i}
          type="button"
          role="radio"
          aria-checked={value === i}
          onClick={() => onChange(i)}
          className={cn(
            "h-8 rounded-full px-3.5 text-[12.5px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal/60",
            value === i ? "bg-tile text-content ring-1 ring-inset ring-hairline" : "text-content-3 hover:text-content"
          )}
        >
          {i === "year" ? `Yearly · −${saving}%` : "Monthly"}
        </button>
      ))}
    </div>
  );
}

/** One "from → to" line in an upgrade or downgrade summary. */
function Change({ label, from, to }: { label: string; from: ReactNode; to: ReactNode }) {
  return (
    <li className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 py-2 text-[13px] sm:grid-cols-[1.3fr_1fr_1fr]">
      <span className="text-content-2">{label}</span>
      <span className="hidden text-content-3 tabular-nums sm:block">{from}</span>
      <span className="font-semibold tabular-nums text-content">{to}</span>
    </li>
  );
}

const STATUS: Record<string, string> = { paid: "Paid", failed: "Failed", review: "Being checked" };

const yesNo = (v: boolean) => (v ? <Check className="h-3.5 w-3.5" aria-label="Yes" /> : <Minus className="h-3.5 w-3.5" aria-label="No" />);

/**
 * Plan, usage and billing for one owner: yourself (Free/Pro) or a workspace
 * you own (Team). Every action goes through actions/billing.actions.ts; the
 * plan shown here only changes once Bachs' webhook has been processed.
 * Checkout is Bachs' hosted page: the browser goes there and comes back to
 * ?checkout=success|cancelled, and the panel then waits for the webhook.
 * Links from the pricing page arrive as ?upgrade=pro|team&interval=…, which
 * preselects the period and brings the relevant offer into view.
 */
export default function BillingPanel({ owner, canManage = true }: { owner: Owner; canManage?: boolean }) {
  const { toast } = useToast();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const intent = params.get("upgrade");
  const returned = params.get("checkout");
  const [data, setData] = useState<BillingOverview | null>(null);
  const [failed, setFailed] = useState(false);
  const [interval, setBillingInterval] = useState<Interval>(params.get("interval") === "month" ? "month" : "year");
  const [seats, setSeats] = useState("");
  const [seatEdit, setSeatEdit] = useState<string | null>(null);
  const [addSeats, setAddSeats] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const offerRef = useRef<HTMLDivElement>(null);
  const ownerKey = owner.type === "user" ? "user" : owner.id;
  const ownerRef = useRef(owner);
  ownerRef.current = owner;

  const load = useCallback(async () => {
    const res = await getBillingOverview(ownerRef.current);
    if (res.ok) {
      setData(res.data);
      setFailed(false);
    } else setFailed(true);
  }, []);

  useEffect(() => {
    void load();
  }, [load, ownerKey]);

  // Arriving from the pricing page: bring the offer into view once it's rendered.
  useEffect(() => {
    if (data && intent && offerRef.current) offerRef.current.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [data, intent]);

  /** Bachs confirms changes by webhook; poll a few times so the panel catches up. */
  const settle = useCallback(
    (note: string) => {
      setPending(note);
      [3000, 8000, 20000, 45000].forEach((ms, i, all) =>
        setTimeout(() => {
          void load();
          if (i === all.length - 1) setPending(null);
        }, ms)
      );
    },
    [load]
  );

  // Back from Bachs' hosted checkout: say what happened once, then drop the flag from the URL.
  const handledReturn = useRef(false);
  useEffect(() => {
    if (!returned || handledReturn.current) return;
    handledReturn.current = true;
    if (returned === "success") settle("Payment received. Confirming it with Bachs; your plan updates here in a moment.");
    else if (returned === "cancelled") {
      toast({ title: "Checkout cancelled", description: "Nothing was charged." });
      const attempt = params.get("attempt");
      if (attempt) void cancelCheckout({ owner: ownerRef.current, attempt });
    }
    const next = new URLSearchParams(params.toString());
    next.delete("checkout");
    next.delete("attempt");
    router.replace(`${pathname}${next.size ? `?${next}` : ""}#billing`, { scroll: false });
  }, [returned, params, pathname, router, settle, toast]);

  // The browser's Back button from checkout can restore this page exactly as it was left, still "Opening checkout…".
  useEffect(() => {
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) setBusy(null);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);

  async function run<T>(key: string, fn: () => Promise<Res<T>>, done?: (d: T) => void) {
    if (busy) return;
    setBusy(key);
    try {
      const r = await fn();
      if (!r.ok) toast({ title: r.message, variant: "destructive" });
      else done?.(r.data);
    } catch {
      toast({ title: "Something went wrong", description: "Nothing was changed. Try again in a moment.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  }

  /** Leaves for Bachs' hosted checkout. The button keeps its busy label until the page changes. */
  const goTo = (url: string) => {
    setBusy("redirect");
    window.location.assign(url);
  };
  const checkout = () => run("checkout", () => startCheckout({ owner, interval, seats: seats ? Number(seats) : undefined }), ({ url }) => goTo(url));
  const portal = () => run("portal", () => openBillingPortal(owner), ({ url }) => window.open(url, "_blank", "noopener"));

  if (failed || !data) {
    return (
      <Panel data-enter id="billing">
        <PanelHeader icon={<CreditCard />} title="Plan and billing" subtitle={failed ? "Billing details couldn't be loaded." : "Loading your plan…"} />
        {failed && (
          <div className="px-5 pb-5">
            <Button size="sm" variant="soft" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        )}
      </Panel>
    );
  }

  const sub = data.subscription;
  const isTeam = owner.type === "workspace";
  const paid = isTeam ? PLANS.team : PLANS.pro;
  const rates = isTeam ? data.prices.team : data.prices.pro;
  const money = (n: number) => formatMoney(n, data.currency);
  const saving = Math.round((1 - rates.year / (rates.month * 12)) * 100);
  const live = !!sub && sub.status !== "canceled";
  const prepaid = data.collection === "prepaid";
  const renewing = live && !!sub?.prepaid;
  const seatsInUse = data.usage.members ?? 1;
  const seatCount = Math.max(seatsInUse, Number(seats) || seatsInUse);
  const offerSeats = renewing && sub ? Math.max(sub.seats, seatsInUse) : seatCount;
  const price = rates[interval];
  const total = price * (isTeam ? offerSeats : 1);
  const trialDays = data.trialEndsAt ? Math.max(0, Math.ceil((new Date(data.trialEndsAt).getTime() - Date.now()) / 86_400_000)) : 0;
  // No plan yet, or a naira plan that renews by paying again.
  const showOffer = canManage && (!live || renewing);
  const highlight = (intent === "pro" && !isTeam) || (intent === "team" && isTeam);
  const free = PLANS.free.limits;

  const checkoutLabel = renewing
    ? `Pay for ${interval === "year" ? "12 more months" : "another month"}`
    : isTeam
      ? `Move ${offerSeats === 1 ? "this workspace" : `${offerSeats} seats`} to Team`
      : "Upgrade to Pro";
  const offerButton = data.configured ? (
    <Button onClick={checkout} disabled={busy !== null}>
      {busy === "checkout" || busy === "redirect" ? "Opening checkout…" : checkoutLabel}
      {busy !== "checkout" && busy !== "redirect" && <ArrowRight />}
    </Button>
  ) : (
    <Button disabled aria-describedby="checkout-closed">
      Checkout opens soon
    </Button>
  );

  return (
    <Panel data-enter id="billing">
      <PanelHeader icon={<CreditCard />} title="Plan and billing" subtitle={isTeam ? "Team is billed per seat; the workspace owner manages it" : "Your personal plan"} />
      <div className="flex flex-col gap-6 px-5 pb-5">
        {/* current plan */}
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[20px] font-bold text-content">{data.planName}</span>
            {data.plan === "trial" && <Pill tone="brand">{trialDays <= 1 ? "Ends today" : `${trialDays} days left`}</Pill>}
            {sub?.status === "past_due" && <Pill tone="warn">Payment failed</Pill>}
            {sub?.prepaid ? <Pill tone="muted">Prepaid</Pill> : sub?.cancelAtPeriodEnd && <Pill tone="muted">Cancelled</Pill>}
          </div>
          <p className="mt-1 text-[13px] leading-relaxed text-content-2">
            {data.plan === "trial" && data.trialEndsAt
              ? `${isTeam ? "Team" : "Pro"} features until ${longDate(new Date(data.trialEndsAt))}, with no card on file. After that you move to Free: nothing is charged and nothing is deleted.`
              : sub?.prepaid && sub.currentPeriodEnd
                ? `Paid until ${longDate(new Date(sub.currentPeriodEnd))}${isTeam ? ` for ${sub.seats} ${sub.seats === 1 ? "seat" : "seats"}` : ""}. Naira plans don't renew by themselves: we'll email you three days before, and paying again adds the new period on after this one.`
                : sub?.cancelAtPeriodEnd && sub.currentPeriodEnd
                ? `${data.planName} stays active until ${longDate(new Date(sub.currentPeriodEnd))}, then this ${isTeam ? "workspace" : "account"} moves to Free.`
                : live && sub?.currentPeriodEnd
                  ? `Renews ${longDate(new Date(sub.currentPeriodEnd))}, billed ${sub.interval === "year" ? "yearly" : "monthly"}${isTeam ? ` for ${sub.seats} ${sub.seats === 1 ? "seat" : "seats"}` : ""}.`
                  : data.plan === "free"
                    ? "Free has no time limit. Upgrade when you need bigger calls, more recording or calendar integration."
                    : ""}
          </p>
          {pending && <p className="mt-2 text-[12.5px] text-content-3" role="status">{pending}</p>}
        </div>

        {sub?.status === "past_due" && (
          <div className="rounded-2xl bg-warn/10 p-4 text-[13px] leading-relaxed text-content ring-1 ring-inset ring-warn/30">
            <p>
              The last payment didn&apos;t go through. Bachs retries it over the next few days and emails a link to pay; update the card in the billing portal to keep{" "}
              {data.planName}.
            </p>
            {canManage && data.portal && (
              <Button size="sm" className="mt-3" onClick={portal} disabled={busy !== null}>
                {busy === "portal" ? "Opening…" : "Update payment method"}
              </Button>
            )}
          </div>
        )}

        {/* usage and what the plan allows */}
        <div className="flex flex-col gap-4">
          <Meter label="Recording this month" used={data.usage.recordingSeconds} of={data.usage.recordingAllowanceSeconds} unit="h" />
          {data.usage.memberLimit !== null && <Meter label={isTeam && live ? "Seats in use" : "Member places in use"} used={seatsInUse} of={data.usage.memberLimit} />}
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-[12.5px] sm:grid-cols-4">
            {[
              ["People in a call", String(data.limits.maxParticipants)],
              ["Recordings kept", keptFor(data.limits.retentionDays)],
              ["Calendar sync", data.limits.calendar ? "Included" : "Pro and Team"],
              ["Export", data.limits.export ? "Included" : "Pro and Team"],
            ].map(([k, v]) => (
              <div key={k}>
                <dt className="text-content-3">{k}</dt>
                <dd className="mt-0.5 font-semibold text-content">{v}</dd>
              </div>
            ))}
          </dl>
          {isTeam && <p className="text-[12.5px] leading-relaxed text-content-3">Members and pending invitations take seats. Guests who join by link never do.</p>}
        </div>

        {!canManage && <p className="text-[12.5px] text-content-3">Only the workspace owner can change the plan.</p>}

        {/* the upgrade offer */}
        {showOffer && (
          <div
            ref={offerRef}
            className={cn("flex flex-col gap-4 rounded-2xl bg-sunken p-4 ring-1 ring-inset sm:p-5", highlight ? "ring-brand/40" : "ring-hairline")}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-[14px] font-bold text-content">{renewing ? `Renew ${data.planName}` : isTeam ? "Move this workspace to Team" : "Upgrade to Pro"}</p>
              <IntervalToggle value={interval} onChange={setBillingInterval} saving={saving} />
            </div>
            {!renewing && (
            <ul className="divide-y divide-hairline">
              <li className="hidden grid-cols-[1.3fr_1fr_1fr] gap-x-4 pb-1.5 text-[11.5px] font-semibold uppercase tracking-wide text-content-3 sm:grid">
                <span />
                <span>Now</span>
                <span>{isTeam ? "Team" : "Pro"}</span>
              </li>
              <Change label="People in a call" from={data.limits.maxParticipants} to={paid.limits.maxParticipants} />
              <Change
                label="Recording a month"
                from={`${hours(data.usage.recordingAllowanceSeconds)} h`}
                to={isTeam ? `${paid.limits.recordingHoursPerMonth * offerSeats} h (${paid.limits.recordingHoursPerMonth} h a seat)` : `${paid.limits.recordingHoursPerMonth} h`}
              />
              <Change label="Recordings kept" from={keptFor(data.limits.retentionDays)} to={keptFor(isTeam ? data.planRetention.team : data.planRetention.pro)} />
              {isTeam && <Change label="Members" from={`Up to ${data.usage.memberLimit}`} to="Your seat count" />}
              <Change label="Google Calendar and Outlook" from={yesNo(data.limits.calendar)} to={yesNo(true)} />
              <Change label="Export" from={yesNo(data.limits.export)} to={yesNo(true)} />
            </ul>
            )}
            {isTeam && !renewing && (
              <label className="flex flex-wrap items-center gap-3 text-[12.5px] font-semibold text-content-2">
                Seats
                <Input
                  type="number"
                  inputMode="numeric"
                  min={seatsInUse}
                  max={500}
                  value={seats}
                  placeholder={String(seatsInUse)}
                  onChange={(e) => setSeats(e.target.value)}
                  className="h-9 w-24"
                />
                <span className="font-normal text-content-3">At least {seatsInUse}: the members and invitations you have now.</span>
              </label>
            )}
            <p className="text-[13px] tabular-nums text-content">
              <span className="font-bold">{money(price)}</span> {isTeam ? "per seat " : ""}{interval === "year" ? `a year (${money(monthlyEquivalent(price, "year", data.currency))}/month equivalent)` : "a month"} ·{" "}
              {prepaid
                ? `${money(total)} once, for ${interval === "year" ? "12 months" : "1 month"}${isTeam ? ` and ${offerSeats} ${offerSeats === 1 ? "seat" : "seats"}` : ""}`
                : interval === "year"
                  ? `${money(total)} billed yearly`
                  : `${money(total)} billed monthly`}
            </p>
            {renewing && sub?.currentPeriodEnd && (
              <p className="-mt-2 text-[12.5px] text-content-3">
                The new period starts {longDate(new Date(sub.currentPeriodEnd))}, when the current one ends.{isTeam ? " Add seats first if you need more." : ""}
              </p>
            )}
            <div className="flex flex-wrap items-center gap-3">
              {offerButton}
              <Link href="/pricing" className="text-[12.5px] font-semibold text-content-2 underline-offset-4 hover:text-content hover:underline">
                Compare all plans
              </Link>
            </div>
            <p id="checkout-closed" className="text-[11.5px] leading-relaxed text-content-3">
              {!data.configured
                ? "Paid plans aren't open in this deployment yet. Everything on your current plan keeps working, and you can upgrade here as soon as checkout opens."
                : prepaid
                  ? "You'll pay on Bachs' secure page by Nigerian card or bank transfer. It's a one-off payment: nothing renews or charges by itself."
                  : "You'll pay on Bachs' secure page by card, in US dollars. It renews automatically; cancel any time and the plan runs to the end of the paid period."}
            </p>
          </div>
        )}

        {/* personal settings: Team lives on each workspace */}
        {!isTeam && (
          <div className={cn("rounded-2xl p-4 ring-1 ring-inset sm:p-5", intent === "team" ? "bg-sunken ring-brand/40" : "ring-hairline")} ref={intent === "team" ? offerRef : undefined}>
            <p className="text-[14px] font-bold text-content">Team, for a workspace</p>
            <p className="mt-1 text-[13px] leading-relaxed text-content-2">
              Team is billed per seat on one workspace, by its owner. {money(data.prices.team.year)} a seat a year, or {money(data.prices.team.month)} a seat a month.
            </p>
            {data.ownedWorkspaces.length > 0 ? (
              <ul className="mt-3 divide-y divide-hairline">
                {data.ownedWorkspaces.map((w) => (
                  <li key={w.id} className="flex items-center justify-between gap-3 py-2.5 text-[13px]">
                    <span className="min-w-0 truncate font-semibold text-content">{w.name}</span>
                    <span className="flex shrink-0 items-center gap-3">
                      <span className="capitalize text-content-3">{w.plan}</span>
                      <Link href={`/workspaces/${w.id}/settings?upgrade=team&interval=${interval}#billing`} className="font-semibold text-content-2 hover:text-content">
                        {w.plan === "team" ? "Manage" : "Set up Team"}
                      </Link>
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <Link href="/workspaces" className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-semibold text-content-2 hover:text-content">
                Create a workspace first <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            )}
          </div>
        )}

        {/* managing a live plan */}
        {canManage && live && sub && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap gap-2">
              {data.portal && (
                <Button variant="soft" onClick={portal} disabled={busy !== null}>
                  {busy === "portal" ? "Opening…" : sub.prepaid ? "Receipts" : "Card, invoices and receipts"}
                </Button>
              )}
              {!sub.prepaid && !sub.cancelAtPeriodEnd && (
                <Button
                  variant="soft"
                  disabled={busy !== null}
                  onClick={() =>
                    run("interval", () => changeBillingInterval({ owner, interval: sub.interval === "year" ? "month" : "year" }), () =>
                      settle(sub.interval === "year" ? "Monthly billing starts at your next renewal." : "Yearly billing starts at your next renewal.")
                    )
                  }
                >
                  {busy === "interval" ? "Changing…" : sub.interval === "year" ? "Switch to monthly" : `Switch to yearly, save ${saving}%`}
                </Button>
              )}
              {isTeam && !sub.prepaid && seatEdit === null && !sub.cancelAtPeriodEnd && (
                <Button variant="soft" disabled={busy !== null} onClick={() => setSeatEdit(String(sub.seats))}>
                  Change seats
                </Button>
              )}
              {isTeam && sub.prepaid && data.seatTopUp && addSeats === null && (
                <Button variant="soft" disabled={busy !== null || !data.configured} onClick={() => setAddSeats("1")}>
                  Add seats
                </Button>
              )}
              {!sub.prepaid &&
                (sub.cancelAtPeriodEnd
                  ? data.portal && (
                      <Button variant="soft" disabled={busy !== null} onClick={portal}>
                        Keep {data.planName} in the billing portal
                      </Button>
                    )
                  : !confirmCancel && (
                      <Button variant="ghost" disabled={busy !== null} onClick={() => setConfirmCancel(true)}>
                        {isTeam ? "Cancel Team" : "Downgrade to Free"}
                      </Button>
                    ))}
            </div>
            {isTeam && owner.type === "workspace" && seatEdit !== null && (
              <div className="flex flex-wrap items-center gap-2">
                <Input type="number" inputMode="numeric" min={seatsInUse} max={500} value={seatEdit} onChange={(e) => setSeatEdit(e.target.value)} className="h-9 w-24" aria-label="Seats" />
                <Button
                  size="sm"
                  disabled={busy !== null || !(Number(seatEdit) >= seatsInUse)}
                  onClick={() =>
                    run("seats", () => changeTeamPlan({ workspaceId: owner.id, seats: Number(seatEdit) }), () => {
                      setSeatEdit(null);
                      settle("Updating seats. Bachs charges or credits the difference for the rest of this period.");
                    })
                  }
                >
                  {busy === "seats" ? "Saving…" : "Save seats"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setSeatEdit(null)}>
                  Close
                </Button>
                <span className="text-[12px] text-content-3">At least {seatsInUse}, the places in use.</span>
              </div>
            )}
            {isTeam && owner.type === "workspace" && addSeats !== null && data.seatTopUp && (
              <div className="flex flex-col gap-2 rounded-2xl bg-sunken p-4 ring-1 ring-inset ring-hairline">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex items-center gap-2 text-[12.5px] font-semibold text-content-2">
                    Add
                    <Input type="number" inputMode="numeric" min={1} max={500} value={addSeats} onChange={(e) => setAddSeats(e.target.value)} className="h-9 w-20" />
                    {Number(addSeats) === 1 ? "seat" : "seats"}
                  </label>
                  <Button
                    size="sm"
                    disabled={busy !== null || !(Number(addSeats) >= 1)}
                    onClick={() => run("topup", () => addPrepaidSeats({ workspaceId: owner.id, add: Number(addSeats) }), ({ url }) => goTo(url))}
                  >
                    {busy === "topup" || busy === "redirect" ? "Opening checkout…" : `Pay ${money(data.seatTopUp.perSeat * Math.max(1, Number(addSeats) || 1))}`}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setAddSeats(null)}>
                    Close
                  </Button>
                </div>
                <p className="text-[12px] leading-relaxed text-content-3">
                  {money(data.seatTopUp.perSeat)} a seat for the {data.seatTopUp.daysLeft} {data.seatTopUp.daysLeft === 1 ? "day" : "days"} left in this period. When you renew, every seat is
                  renewed together.
                </p>
              </div>
            )}
            {confirmCancel && (
              <div role="alertdialog" aria-label={`Cancel ${data.planName}`} className="rounded-2xl bg-sunken p-4 ring-1 ring-inset ring-hairline">
                <p className="text-[13px] font-semibold text-content">
                  {data.planName} stays until {sub.currentPeriodEnd ? longDate(new Date(sub.currentPeriodEnd)) : "the end of the paid period"}. Then Free applies:
                </p>
                <ul className="mt-2 list-disc pl-5 text-[13px] leading-relaxed text-content-2">
                  <li>Calls of up to {free.maxParticipants} people and {free.recordingHoursPerMonth} hours of recording a month.</li>
                  <li>Recordings older than {keptFor(data.planRetention.free)} are removed after a further 30 days.</li>
                  {isTeam ? <li>No new members beyond {free.workspaceMembers}; current members stay.</li> : <li>Calendar sync and export stop.</li>}
                </ul>
                <div className="mt-3 flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="danger-solid"
                    disabled={busy !== null}
                    onClick={() =>
                      run("cancel", () => cancelPlan(owner), () => {
                        setConfirmCancel(false);
                        settle("Cancellation scheduled.");
                      })
                    }
                  >
                    {busy === "cancel" ? "Cancelling…" : "Cancel at period end"}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmCancel(false)}>
                    Keep {data.planName}
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}

        {/* history */}
        {(data.history.length > 0 || live) && (
          <div>
            <p className="mb-2 flex items-center gap-2 text-[12px] font-semibold text-content-2">
              <Receipt className="h-3.5 w-3.5" /> Billing history
            </p>
            {data.history.length === 0 ? (
              <p className="text-[12.5px] text-content-3">No payments yet.</p>
            ) : (
              <ul className="divide-y divide-hairline">
                {data.history.map((h) => (
                  <li key={h.id} className="flex items-center gap-3 py-2 text-[12.5px]">
                    <span className="w-28 shrink-0 text-content-2">{h.billedAt ? longDate(new Date(h.billedAt)) : "Pending"}</span>
                    <span className="flex-1 font-mono tabular-nums text-content">{minorToText(h.total, h.currency)}</span>
                    <span className={cn("text-content-3", h.status === "failed" && "text-danger")}>{STATUS[h.status] ?? h.status.replace("_", " ")}</span>
                  </li>
                ))}
              </ul>
            )}
            {data.history.length > 0 && data.portal && <p className="mt-2 text-[12px] text-content-3">Invoices and receipts are in the billing portal.</p>}
          </div>
        )}
      </div>
    </Panel>
  );
}
