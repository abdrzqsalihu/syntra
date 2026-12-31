# Syntra

Video meetings for teams, with the follow-up built in. Schedule a call, meet on video, and keep the notes, decisions, tasks and chat from every meeting organised in shared workspaces.

## What's in it

- **Meetings**: instant meetings, scheduled meetings with invitees and calendar invitations, a personal room, and short public links (`/meeting/abc-defg-hij`). Workspace members and invited Syntra users go straight in; everyone else waits in a waiting room until the host or a meeting admin admits them.
- **In the call**: audio, video, screen share, reactions, chat, layouts, meeting admins (cohosts), and recording (host or meeting admin, within the plan's monthly allowance).
- **After the call**: a record per meeting with attendance, notes and decisions (with per-meeting visibility), tasks (workspace or personal), chat history and recordings. People who attended with a Syntra account keep read-only access.
- **Workspaces**: Clerk Organizations with Syntra's own owner/admin/member roles, invitations, an audit log, export to ZIP, and deletion with a 30-day restore window.
- **Plans**: Free, Pro and Team, billed through Bachs (USD subscriptions; prepaid NGN for Nigeria, priced by request country); a 7-day no-card trial for new accounts. All limits live in [lib/billing/plans.ts](lib/billing/plans.ts) and are enforced on the server in [lib/billing/entitlements.ts](lib/billing/entitlements.ts).
- **Notifications**: in-app tray, email (Resend), and optional browser push.
- **Integrations**: Google Calendar and Outlook (events, invitations, busy times).
- **Platform admin** at `/admin`, restricted to `ADMIN_USER_IDS`: accounts, workspaces, trials, suspensions, subscriptions, delivery failures, admin audit trail. No access to notes, chat or recordings.

Deliberately not built yet: AI notes, transcription, direct messages, channels.

## Stack

Next.js 16 (App Router), React 19, Tailwind; Clerk (auth, organizations); Stream Video; Postgres with Drizzle ORM (Neon in production); Resend; Bachs (payments); web-push; fflate.

## Getting started

Requirements: Node.js, **pnpm**, a Postgres database, and Clerk and Stream accounts. Everything else (Resend, Bachs, calendar, push, Sentry) is optional for local development: each feature turns itself off when its keys are missing.

```bash
pnpm install
cp .env.example .env.local   # fill in at least Clerk, Stream, DATABASE_URL, NEXT_PUBLIC_BASE_URL
pnpm db:migrate              # apply migrations to the database in DATABASE_URL(_UNPOOLED)
pnpm stream:access --apply   # once per Stream app: roles and grants (without --apply it only shows the changes)
pnpm dev
```

Scripts: `pnpm typecheck`, `pnpm lint`, `pnpm test:unit`, `pnpm test` (unit plus integration tests), `pnpm build`, `pnpm db:generate` after a schema change, `pnpm db:studio`.

Integration tests need a separate database, never production. Put a test branch's `DATABASE_URL` and `DATABASE_URL_UNPOOLED` in `.env.test.local`, then run `pnpm db:migrate:test` and `pnpm test:db:init` once. The test run refuses any host that matches `.env.local` or `PRODUCTION_DATABASE_HOSTS`, and needs the marker table `test:db:init` creates. Email and push are replaced by an in-memory outbox during tests. Without `.env.test.local`, `pnpm test` runs the unit tests only. `pnpm test:db:reset` empties the test database.

A second dev server against the test database can run beside your normal one: set `NEXT_DIST_DIR=.next-e2e` so the two don't share a build folder.

## How it fits together

| Area | Where |
| --- | --- |
| Meeting access (Stream roles, waiting room, auto-admit, participant cap, recording start) | [lib/meetingAccess.ts](lib/meetingAccess.ts), [scripts/setup-stream-access.mjs](scripts/setup-stream-access.mjs) |
| Workspace authorisation and audit | [lib/workspace-access.ts](lib/workspace-access.ts) |
| Meeting record access (members, creator, attendees) | [lib/meeting-continuity-access.ts](lib/meeting-continuity-access.ts), [lib/notes-access.ts](lib/notes-access.ts) |
| Recording playback (access-checked, fresh Stream URL) | [app/api/recordings/[id]/play](app/api/recordings/[id]/play/route.ts) |
| Webhooks (Stream, Clerk, Bachs), idempotent with retries | [lib/webhook-inbox.ts](lib/webhook-inbox.ts), `app/api/webhooks/*` |
| Plans, prices per currency, trial, entitlements, Bachs | [lib/billing/](lib/billing/) |
| Calendar sync, `.ics` | [lib/calendar/](lib/calendar/), [lib/ics.ts](lib/ics.ts) |
| Account and workspace deletion, retention | [lib/account-lifecycle.ts](lib/account-lifecycle.ts), [lib/retention.ts](lib/retention.ts) |
| Scheduled jobs (frequent / hourly / daily, leased) | [lib/cron/jobs.ts](lib/cron/jobs.ts), `app/api/cron/*` |
| Monitoring | [lib/monitoring.ts](lib/monitoring.ts), [instrumentation.ts](instrumentation.ts) |

## Deploying

See [docs/launch.md](docs/launch.md) for the production checklist: environment, webhooks, scheduler (cron-job.org), Bachs, calendar apps, push, Sentry, legal pages and costs.

## License

[MIT](LICENSE)
