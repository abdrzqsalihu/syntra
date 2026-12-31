# Syntra setup guide

Live site: `https://syntra.vynix.studio` · Vercel project: `syntra` · DNS: Cloudflare (free).

Every variable is listed, with a placeholder, in [.env.example](../.env.example). To add one in Vercel: https://vercel.com/dashboard → **syntra** → **Settings** → **Environment Variables** → add it with Environment **Production** → Save. New values take effect at the next deploy.

## Already done

- **Generated and stored in your `.env.local`** (gitignored, never committed). Copy each value into Vercel:
  - `CALENDAR_TOKEN_KEY`: encrypts stored Google and Outlook tokens. Never change it after people connect calendars.
  - `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`: push notification keys.
  - `ADMIN_USER_IDS`: your Clerk user id (`user_2o2VDwCNG68fcd7mRjFSBrn2OyA`).
  - `MICROSOFT_TENANT`: `common`.
- **Already in Vercel:**
  - Clerk, Stream, Neon, Resend;
  - `CRON_SECRET`;
  - `NEXT_PUBLIC_BASE_URL`.
- **Built:**
  - Bachs payments: USD subscriptions; prepaid naira for Nigeria.
  - Pricing by country.
  - Google and Outlook calendar.
  - Push.
  - Scheduled job endpoints.
  - Sentry reporting.

## Your steps

### 1. Vercel: add the generated values
Copy the six values listed under "Already done" from `.env.local` into Vercel. Mark `VAPID_PRIVATE_KEY` and `CALENDAR_TOKEN_KEY` as **Sensitive**.

### 2. Clerk webhook (free; Clerk stays on Development)
1. https://dashboard.clerk.com → Syntra → **Configure → Webhooks** → **Add Endpoint**.
2. URL: `https://syntra.vynix.studio/api/webhooks/clerk`
3. Events: `user.created`, `user.updated`, `user.deleted`, `organization.updated`, `organization.deleted`, `organizationMembership.created`, `organizationMembership.deleted`
4. Create, then copy the **Signing Secret**. It goes into `CLERK_WEBHOOK_SIGNING_SECRET`.
5. Also set `TRIAL_ELIGIBLE_FROM` to your launch moment, for example `2027-01-15T00:00:00Z`.

### 3. cron-job.org: scheduled jobs (free, needed for launch)
1. Sign up at https://console.cron-job.org/signup. Go to **Settings** and set the time zone to **UTC**.
2. **Cronjobs → Create cronjob**, three times:

| Title | URL | Schedule |
|---|---|---|
| Syntra frequent | `https://syntra.vynix.studio/api/cron/frequent` | every 15 minutes (`*/15 * * * *`) |
| Syntra hourly | `https://syntra.vynix.studio/api/cron/hourly` | every hour at minute 7 |
| Syntra daily | `https://syntra.vynix.studio/api/cron/daily` | daily at 03:15 |

3. For each job, open the **Advanced** tab:
   - Method **POST**.
   - Header `Authorization` with the value `Bearer ` followed by your `CRON_SECRET`. Use the value in Vercel; if you can't view it there, set Vercel's to the one in `.env.local`.
   - Timeout **30 s**.
4. Test: **Test run** returns `200` and `"ok":true`. Each job's **History** tab lists past runs.

### 4. Bachs payments (free to set up; fees per payment)
Dashboard: https://app.bachs.io · Docs: https://docs.bachs.io

**Sandbox, on your computer:**
1. In **Sandbox** mode go to **Developers → API keys → Create key**:
   - Permissions: checkout sessions, products, subscriptions, customers.
   - Put the key in `.env.local` as `BACHS_API_KEY`.
2. Run `pnpm billing:setup-products` and paste the four `BACHS_PRODUCT_…` lines it prints into `.env.local`.
3. Add `BACHS_RETURN_BASE_URL=https://syntra.vynix.studio` to `.env.local`.
4. Forward webhooks to your machine: run `bachs listen --forward-to localhost:3000/api/webhooks/bachs`, and put the secret it prints in `BACHS_WEBHOOK_SECRET`.
5. Run `pnpm dev`, then go to Settings → Billing:
   - Upgrade with a test card (Docs → Testing). Within a minute the plan reads Pro.
   - Try a decline card: you see "Payment failed".
   - Cancel: the plan stays Pro until its end date.

**Live, after Bachs verifies your account:**
1. Switch to **Live**, create a key, and run `BACHS_API_KEY=sk_live_… pnpm billing:setup-products`.
2. **Developers → Webhooks → Add endpoint**:
   - URL: `https://syntra.vynix.studio/api/webhooks/bachs`
   - Events: `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, `invoice.paid`, `invoice.payment_failed`, `checkout.completed`, `checkout.expired`, `collection.failed`
3. **Settings → Customer portal**: allow card updates and cancelling.
4. In Vercel set `BACHS_API_KEY`, `BACHS_WEBHOOK_SECRET` and the four `BACHS_PRODUCT_…` variables. Do not set `BACHS_RETURN_BASE_URL` there.

Never put sandbox keys in Vercel Production: test cards would grant paid plans.

### 5. Google Calendar (free, optional for launch)
1. https://console.cloud.google.com → project picker → **New project** "Syntra".
2. Enable the Calendar API: https://console.cloud.google.com/apis/library/calendar-json.googleapis.com
3. https://console.cloud.google.com/auth/overview → **Get started**: app name "Syntra", audience **External**, your email.
4. **Branding**:
   - Home page `https://syntra.vynix.studio`; privacy `…/privacy`; terms `…/terms`.
   - Authorised domain `vynix.studio`.
5. **Audience → Test users**: add your Google address.
6. **Data Access → Add or remove scopes**:
   - `https://www.googleapis.com/auth/calendar.events`
   - `https://www.googleapis.com/auth/calendar.freebusy`
   - `openid`
   - `email`
7. **Clients → Create client** → Web application:
   - Redirect URI `https://syntra.vynix.studio/api/calendar/google/callback`.
   - Copy the ID and secret into `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`.
8. Test: Settings → Calendar → Connect Google, then schedule a meeting. It appears in Google Calendar.

While the app is in **Testing**, only the test users you added can connect, and they must reconnect every 7 days. To open it to everyone, submit it in **Verification Center**. That needs `vynix.studio` verified in https://search.google.com/search-console and a short demo video. It is free and takes days to weeks.

### 6. Outlook Calendar (free, optional for launch)
1. https://entra.microsoft.com → **App registrations → New registration**:
   - Name: "Syntra".
   - Account types: **Any Entra ID Tenant + Personal Microsoft accounts**.
   - Redirect URI: **Web**, `https://syntra.vynix.studio/api/calendar/microsoft/callback`.
2. Copy the **Application (client) ID** into `MICROSOFT_CLIENT_ID`.
3. **Certificates & secrets → New client secret**: copy the **Value** into `MICROSOFT_CLIENT_SECRET`. It is shown only once.
4. **API permissions → Microsoft Graph → Delegated**: `Calendars.ReadWrite`, `User.Read`, `offline_access`, `openid`, `email`.
5. Test it the same way as Google. Personal Outlook.com accounts sync meetings but don't show busy times.

### 7. Push notifications (keys done)
After deploying: Settings → Notifications → **Turn on** → allow the browser prompt → **Send a test**. A "Syntra" notification appears. On iPhone, add Syntra to the Home Screen first.

### 8. Sentry (free, optional)
1. https://sentry.io/signup → project with platform **Next.js** → **Client Keys (DSN)** → copy it into `SENTRY_DSN`.
2. Test: `/admin` → **Send a test error**.

### 9. Before deploying this version
1. **Database:** nothing to do. Migration 0009 was applied to production on 31 December 2026 (10 migrations in all; Neon backup branch `backup-pre-0009`). It only added to the database, so the version now live keeps working.
   - After the deploy, run `pnpm stream:access` to see the changes to the live Stream app, then `pnpm stream:access --apply`. Not before: the old version still relies on the old permissions.
2. **Legal pages:** fill in the placeholders in `/terms` and `/privacy` and remove the draft banner in `components/marketing/LegalDoc.tsx`.

## Clerk

Production stays on the Clerk **Development** instance, as you chose. It works on `syntra.vynix.studio` today: sign-in returns 200 with the `pk_test_` key.

**Limitations of a Development instance** (from Clerk's docs):
- At most **100 users**.
- Clerk says it is "not suitable for production workloads".
- Sign-in state is passed in the URL (`__clerk_db_jwt`) rather than a secure cookie, which Clerk calls less secure.
- Sign-in pages are on an `accounts.dev` address, and emails are marked as development.
- Social sign-ins use Clerk's shared credentials.

**A free route to Production, if you want it later.** You already own `vynix.studio`, so no domain purchase is needed.
- **Cost:** Clerk's free Hobby plan allows a Production instance (50,000 retained users). Its DNS records go in Cloudflare, which is free.
- **The catch is the migration:**
  - Production starts with no users and gives every user a **new id**.
  - Organisations are **not** copied, so the workspace would need recreating.
  - Passwords carry over only via the Dashboard's CSV export.
- **Ways to keep the 7 accounts and the workspace:**
  1. Import the users with Clerk's migration tool. Then run a one-time script that changes the old ids to the new ones throughout Syntra's database, and recreate the organisation the same way.
  2. Import the users with their old id saved as `external_id`. Then change Syntra to read that id: a code change, and riskier.

Nothing has been switched. Option 1 is the safer one when you decide to do it.

## Costs

**No extra monthly cost:** Vercel Hobby, Neon, Clerk Development, Resend, cron-job.org, Google and Microsoft apps, Sentry free plan.

**Usage-based:**
- **Stream:** the first $100 of usage each month is free.
- **Bachs, per payment:**
  - USD card 5% + $0.40;
  - naira card 2% and bank transfer 1.5%, capped at ₦2,000.

Recordings are kept 14 days. A longer-retention bucket is optional and costs money, so it's left out.
