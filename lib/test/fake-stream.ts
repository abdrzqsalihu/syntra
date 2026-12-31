import { vi } from "vitest";

/**
 * A stand-in for Stream's video API with the behaviour Syntra relies on:
 * members and roles, who is in a call, one recording at a time, files, and
 * errors with an HTTP status. Use it in place of the client module:
 *
 *   vi.mock("@/lib/stream-client", async () => (await import("@/lib/test/fake-stream")).streamClientModule);
 */
export class FakeStreamError extends Error {
  metadata: { responseCode?: number };
  constructor(message: string, status?: number) {
    super(message);
    this.metadata = { responseCode: status };
  }
}

type File = { session_id: string; filename: string; url: string; start_time: string; end_time: string };
type Member = { user_id: string; role?: string; custom?: Record<string, unknown> };
export type FakeCall = {
  id: string;
  ownerId: string;
  members: Member[];
  inCall: { user: { id: string }; user_session_id: string }[];
  sessionStartedAt: Date | null;
  endedAt: Date | null;
  recording: boolean;
  files: File[];
  blocked: Set<string>;
  /** Files Stream still lists but no longer has. */
  missing: Set<string>;
  limits: Record<string, unknown>;
};

export const stream = {
  calls: new Map<string, FakeCall>(),
  log: [] as string[],
  /** Next calls of a method that fail: a status, or null for no answer. */
  failures: new Map<string, (number | null)[]>(),
  add(id: string, ownerId: string): FakeCall {
    const c: FakeCall = { id, ownerId, members: [{ user_id: ownerId, role: "admin" }], inCall: [], sessionStartedAt: null, endedAt: null, recording: false, files: [], blocked: new Set(), missing: new Set(), limits: {} };
    this.calls.set(id, c);
    return c;
  },
  fail(method: string, ...statuses: (number | null)[]) {
    this.failures.set(method, statuses);
  },
  count(entry: string) {
    return this.log.filter((l) => l === entry).length;
  },
  reset() {
    this.log = [];
    this.failures.clear();
  },
};

function step(method: string, id: string): FakeCall {
  stream.log.push(`${method}:${id}`);
  const queued = stream.failures.get(method);
  if (queued?.length) {
    const status = queued.shift();
    throw new FakeStreamError(`${method} failed`, status ?? undefined);
  }
  const c = stream.calls.get(id);
  if (!c) throw new FakeStreamError("Can't find call", 404);
  return c;
}

const callResponse = (c: FakeCall) => ({
  id: c.id,
  created_by: { id: c.ownerId, name: "Host" },
  custom: { description: "Test call" },
  recording: c.recording,
  ended_at: c.endedAt ?? undefined,
  settings: { limits: c.limits },
  session: c.sessionStartedAt ? { id: `${c.id}-session`, started_at: c.sessionStartedAt, participants: c.inCall, participants_count_by_role: { any: c.inCall.length } } : undefined,
});

const call = (id: string) => ({
  get: vi.fn(async (r?: { members_limit?: number }) => {
    const c = step("get", id);
    return { call: callResponse(c), members: c.members.slice(0, r?.members_limit ?? 25) };
  }),
  queryMembers: async (r: { filter_conditions: { user_id?: string; role?: string } }) => {
    const { user_id, role } = r.filter_conditions;
    return { members: step("queryMembers", id).members.filter((m) => (user_id === undefined || m.user_id === user_id) && (role === undefined || m.role === role)) };
  },
  update: async (r: { settings_override?: { limits?: Record<string, unknown> } }) => {
    Object.assign(step("update", id).limits, r.settings_override?.limits);
  },
  updateCallMembers: async (r: { update_members?: Member[]; remove_members?: string[] }) => {
    const c = step("updateCallMembers", id);
    // As Stream does: what isn't sent is gone, `custom` included.
    for (const m of r.update_members ?? []) c.members = [...c.members.filter((x) => x.user_id !== m.user_id), { custom: {}, ...m }];
    c.members = c.members.filter((m) => !r.remove_members?.includes(m.user_id));
  },
  blockUser: async (r: { user_id: string }) => {
    const c = step("blockUser", id);
    c.blocked.add(r.user_id);
    c.inCall = c.inCall.filter((p) => p.user.id !== r.user_id);
  },
  unblockUser: async (r: { user_id: string }) => void step("unblockUser", id).blocked.delete(r.user_id),
  muteUsers: async () => void step("muteUsers", id),
  end: async () => {
    const c = step("end", id);
    c.endedAt = new Date();
    c.inCall = [];
  },
  startRecording: async () => {
    const c = step("startRecording", id);
    if (c.recording) throw new FakeStreamError("already recording", 400);
    c.recording = true;
  },
  stopRecording: async () => {
    const c = step("stopRecording", id);
    if (!c.recording) throw new FakeStreamError("not recording", 400);
    c.recording = false;
  },
  listRecordings: async () => ({ recordings: step("listRecordings", id).files }),
  deleteRecording: async (f: { session: string; filename: string }) => {
    const c = step("deleteRecording", id);
    if (c.missing.has(f.filename) || !c.files.some((x) => x.filename === f.filename)) throw new FakeStreamError("recording not found", 404);
    c.files = c.files.filter((x) => x.filename !== f.filename);
    stream.log.push(`deleted:${f.filename}`);
  },
});

const client = {
  upsertUsers: async () => {},
  video: {
    call: (_type: string, id: string) => call(id),
    queryCalls: async (r: { filter_conditions: { members: { $in: string[] } } }) => ({
      calls: [...stream.calls.values()].filter((c) => c.members.some((m) => r.filter_conditions.members.$in.includes(m.user_id))).map((c) => ({ call: callResponse(c), members: c.members })),
    }),
  },
};

export const streamClientModule = {
  streamClient: () => client,
  streamCall: (id: string) => call(id),
  streamStatus: (e: unknown) => (e as FakeStreamError)?.metadata?.responseCode ?? null,
  kickFromCall: async (id: string, userId: string) => {
    const c = step("kick", id);
    stream.log.push(`kicked:${userId}`);
    c.inCall = c.inCall.filter((p) => p.user.id !== userId);
  },
};
