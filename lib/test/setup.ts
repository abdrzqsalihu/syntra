/**
 * Runs in every test worker before any test file.
 *
 * 1. Re-checks that the database URL is not production (vitest.config.ts
 *    already checked; this catches a test that loads its own env).
 * 2. Replaces Resend and web-push with fakes that record into the outbox,
 *    so no email or push is ever delivered, even with real keys configured.
 * 3. Blocks fetch to the external providers the app talks to, so a missed
 *    mock fails loudly instead of calling a live API.
 */
import { vi } from "vitest";

import { dbHost } from "./db-target";
import { outbox, type SentEmail } from "./outbox";

const prodHosts = (process.env.SYNTRA_PRODUCTION_DB_HOSTS ?? "").split(",").filter(Boolean);
const currentHost = dbHost(process.env.DATABASE_URL);
if (currentHost && prodHosts.includes(currentHost)) {
  throw new Error(`Test worker is pointed at the production database (${currentHost}). Aborting.`);
}

vi.mock("resend", () => {
  let n = 0;
  class Resend {
    emails = {
      send: async (msg: Record<string, unknown>, opts?: { idempotencyKey?: string }) => {
        if (outbox.failNextEmail) {
          const error = outbox.failNextEmail;
          outbox.failNextEmail = null;
          return { data: null, error };
        }
        outbox.emails.push({ ...(msg as unknown as SentEmail), idempotencyKey: opts?.idempotencyKey });
        return { data: { id: `test_email_${++n}` }, error: null };
      },
    };
    constructor(public key?: string) {}
  }
  return { Resend };
});

vi.mock("web-push", () => {
  const sendNotification = async (sub: { endpoint: string }, body: string) => {
    outbox.pushes.push({ endpoint: sub.endpoint, body });
    return { statusCode: 201, body: "", headers: {} };
  };
  const setVapidDetails = () => {};
  return { default: { sendNotification, setVapidDetails }, sendNotification, setVapidDetails };
});

const BLOCKED_HOSTS = [
  "api.resend.com",
  "api.paddle.com",
  "sandbox-api.paddle.com",
  "api.bachs.io",
  "sandbox-api.bachs.io",
  "oauth2.googleapis.com",
  "www.googleapis.com",
  "login.microsoftonline.com",
  "graph.microsoft.com",
  "api.clerk.com",
  "video.stream-io-api.com",
  "chat.stream-io-api.com",
];

const realFetch = globalThis.fetch;
globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
  let host = "";
  try {
    host = new URL(url).hostname;
  } catch {
    /* relative URL: let the real fetch decide */
  }
  if (BLOCKED_HOSTS.some((h) => host === h || host.endsWith(`.${h}`))) {
    throw new Error(`Tests must not call ${host}. Mock it instead.`);
  }
  return realFetch(input, init);
}) as typeof fetch;
