// Configures Stream so that only people the host has admitted can join a meeting.
//
//   pnpm stream:access
//
// Idempotent. Run it once per Stream app (development and production).
// It creates two roles and rewrites the grants of the "default" call type:
//   - user        every Stream user (members and guests) outside a call they belong to: nothing.
//                 Calls are created only by Syntra's server (lib/meetingAccess.ts) with the
//                 secret key, so meetings always exist in Syntra's database too, and nobody can
//                 read a call they haven't been admitted to.
//   - pending     someone who asked to join: nothing. Waiting-room state is read through
//                 Syntra's server actions, so they can't read the call or its member list.
//   - participant someone the host admitted: can join and use audio, video, screen share and reactions.
//                 No list-recordings: recordings are only reachable through Syntra's own
//                 access check (app/api/recordings/[id]/play), never straight from Stream.
//   - cohost      a meeting admin the host appointed: participant rights plus muting others,
//                 stopping a recording and pinning for everyone. Admission, removal and role changes go
//                 through Syntra's server actions, so cohosts deliberately get no
//                 update-call-member / update-call-permissions grant (they can't promote
//                 themselves or demote the host via Stream's API).
//   - admin       the host (added by the server when a meeting is created): Stream's defaults,
//                 minus start-recording.
// Nobody can start a recording straight through Stream: recordings start via
// Syntra's server (startRecordingFor in lib/meetingAccess.ts), which checks the
// role and the plan's monthly recording allowance first. Stopping stays direct.
// Nothing here can be bypassed from the browser, because Stream enforces it on its API.
import { StreamClient } from "@stream-io/node-sdk";
import fs from "node:fs";

const env = { ...Object.fromEntries(
  (fs.existsSync(".env.local") ? fs.readFileSync(".env.local", "utf8") : "")
    .split(/\r?\n/).filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim()]; })
), ...process.env };

const apiKey = env.NEXT_PUBLIC_STREAM_API_KEY;
const secret = env.STREAM_SECRET_KEY;
if (!apiKey || !secret) throw new Error("NEXT_PUBLIC_STREAM_API_KEY and STREAM_SECRET_KEY are required");

const client = new StreamClient(apiKey, secret);

for (const name of ["pending", "participant", "cohost"]) {
  try {
    await client.createRole({ name });
    console.log("created role", name);
  } catch {
    console.log("role exists", name);
  }
}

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

const grants = {
  user: [],
  pending: [],
  participant,
  // Verified against this app's own live call-type grants (the "admin" role
  // already carries these): Stream's actual permission names are
  // start-recording/stop-recording and pin-call-track, not the
  // *-record-call/pin-for-everyone strings the SDK's type file also lists.
  cohost: [...participant, "mute-users", "stop-recording", "pin-call-track"],
};

// The admin role keeps whatever Stream gives it, without start-recording.
const current = await client.video.getCallType({ name: "default" });
grants.admin = (current.grants.admin || []).filter((g) => g !== "start-recording");

await client.video.updateCallType({ name: "default", grants });
const t = await client.video.getCallType({ name: "default" });
for (const role of Object.keys(grants)) console.log(role.padEnd(12), (t.grants[role] || []).join(", "));
