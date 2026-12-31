// Configures Stream so that only people the host has admitted can join a meeting,
// and nothing Syntra decides (recording, limits, roles) can be done around it.
//
//   pnpm stream:access           shows what would change, and changes nothing
//   pnpm stream:access --apply   makes the changes
//
// It reads the keys in .env.local, so it changes whichever Stream app those belong to
// (production and local development share one). Safe to repeat.
//
// Every role gets an explicit list on the "default" call type, the only type Syntra uses:
//   - participant someone the host admitted: join, audio, video, screen share, reactions.
//                 No list-recordings: recordings are only reachable through Syntra's own
//                 access check (app/api/recordings/[id]/play), never straight from Stream.
//   - cohost      a meeting admin the host appointed: a participant who can also mute others
//                 and pin for everyone.
//   - admin       the host (added by the server when a meeting is created): a cohost who can
//                 also end the call. Nothing else: Stream's defaults would let a host raise
//                 the participant cap or the time limit, change roles, record, or stream to
//                 other services, all without Syntra knowing.
//   - pending     asked to join, or was turned away: nothing. Waiting-room state is read
//                 through Syntra's server actions.
//   - everything else (user, guest, anonymous, call_member, ...): nothing. Stream adds a
//                 person's app-wide role to their role in the call, and anyone can make
//                 themselves a Stream "guest" without signing in, so join-call on any of
//                 these would walk past the waiting room.
// Recording starts and stops, admission, removal and roles all go through Syntra's server,
// which uses the secret key and isn't subject to these lists.
//
// The other call types Stream creates (livestream, audio_room, ...) are emptied too: Syntra
// never uses them, and by default they let any user create a call and record it.
// Creating Stream guest users from a browser is switched off: Syntra's guests are ordinary
// users made by its server.
import { StreamClient } from "@stream-io/node-sdk";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

const participant = [
  "join-call",
  "read-call",
  "send-audio",
  "send-video",
  "screenshare",
  "create-call-reaction",
  "send-event",
  "enable-noise-cancellation-any-team",
];
const cohost = [...participant, "mute-users", "pin-call-track"];
const ACCESS = { participant, cohost, admin: [...cohost, "end-call"] };

// Stream's own roles for its dashboard and server tools; no Syntra user ever has them.
const STREAM_INTERNAL = new Set(["global_admin", "global_read_only", "global_moderator"]);

/** The grants a call type should have, for every role it or the app knows. */
export function wantedGrants(callType, currentGrants, appRoles) {
  const roles = [...new Set([...Object.keys(currentGrants), ...(callType === "default" ? appRoles : [])])].filter((r) => !STREAM_INTERNAL.has(r));
  if (callType !== "default") return Object.fromEntries(roles.map((r) => [r, []]));
  return { ...Object.fromEntries(roles.map((r) => [r, []])), ...ACCESS, pending: [] };
}

export function grantChanges(current, wanted) {
  return Object.entries(wanted).flatMap(([role, list]) => {
    const now = current[role] ?? [];
    const added = list.filter((g) => !now.includes(g));
    const removed = now.filter((g) => !list.includes(g));
    return added.length || removed.length ? [{ role, added, removed }] : [];
  });
}

async function main() {
  const apply = process.argv.includes("--apply");
  const env = { ...Object.fromEntries(
    (fs.existsSync(".env.local") ? fs.readFileSync(".env.local", "utf8") : "")
      .split(/\r?\n/).filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
  ), ...process.env };
  const apiKey = env.NEXT_PUBLIC_STREAM_API_KEY;
  const secret = env.STREAM_SECRET_KEY;
  if (!apiKey || !secret) throw new Error("NEXT_PUBLIC_STREAM_API_KEY and STREAM_SECRET_KEY are required");
  const client = new StreamClient(apiKey, secret, { timeout: 10000 });

  const roles = (await client.listRoles()).roles.map((r) => r.name);
  for (const name of ["pending", "participant", "cohost"].filter((r) => !roles.includes(r))) {
    console.log("role to create:", name);
    if (apply) await client.createRole({ name });
  }

  const { call_types } = await client.video.listCallTypes();
  let failed = false;
  for (const [name, type] of Object.entries(call_types)) {
    // Channel and feed roles belong to Stream's other products and can't be granted on a call type.
    const appRoles = roles.filter((r) => !/^(channel|feed)_/.test(r));
    const wanted = wantedGrants(name, type.grants, name === "default" ? appRoles.filter((r) => r in type.grants || r in ACCESS) : []);
    const changes = grantChanges(type.grants, wanted);
    console.log(`\n${name}: ${changes.length ? "" : "nothing to change"}`);
    for (const c of changes) {
      if (c.added.length) console.log(`  ${c.role} + ${c.added.join(", ")}`);
      if (c.removed.length) console.log(`  ${c.role} - ${c.removed.join(", ")}`);
    }
    if (!apply || !changes.length) continue;
    await client.video.updateCallType({ name, grants: wanted });
    // Read back: this is what Stream enforces, not what was asked for.
    const left = grantChanges((await client.video.getCallType({ name })).grants, wanted);
    if (left.length) {
      failed = true;
      console.error("  NOT APPLIED:", JSON.stringify(left));
    }
  }

  const { app } = await client.getApp();
  console.log(`\nguest users from the browser: ${app.guest_user_creation_disabled ? "already off" : apply ? "switching off" : "to be switched off"}`);
  if (apply && !app.guest_user_creation_disabled) {
    await client.updateApp({ guest_user_creation_disabled: true });
    if (!(await client.getApp()).app.guest_user_creation_disabled) {
      failed = true;
      console.error("  NOT APPLIED: switch it off in the Stream dashboard");
    }
  }
  if (app.disable_auth_checks) {
    failed = true;
    console.error("Authentication checks are DISABLED on this app: anyone can act as anyone. Turn them on in the Stream dashboard.");
  }
  console.log(apply ? (failed ? "\nFinished with problems, see above." : "\nDone.") : "\nNothing was changed. Run it with --apply to make these changes.");
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
