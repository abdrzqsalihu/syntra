/**
 * What tests would have sent. `lib/test/setup.ts` replaces the Resend SDK and
 * web-push with fakes that record here instead of reaching the network, so a
 * test can check that the right email or push was produced.
 */

export type SentEmail = {
  from: string;
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  attachments?: { filename: string; content: Buffer | string; contentType?: string }[];
  idempotencyKey?: string;
};

export type SentPush = { endpoint: string; body: string };

export const outbox = {
  emails: [] as SentEmail[],
  pushes: [] as SentPush[],
  /** Next Resend call returns this error instead of accepting the email. */
  failNextEmail: null as null | { name: string; message: string },
  clear() {
    this.emails.length = 0;
    this.pushes.length = 0;
    this.failNextEmail = null;
  },
  emailsTo(address: string) {
    return this.emails.filter((e) => (Array.isArray(e.to) ? e.to : [e.to]).includes(address));
  },
};
