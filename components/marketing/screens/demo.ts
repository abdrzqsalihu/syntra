/**
 * Demonstration content shared by every marketing screen, so the whole page
 * follows one meeting: "Design review" in the Acme Product workspace, from
 * being scheduled to what it left behind. Fictional people and workspaces.
 */

export const MEETING = {
  title: "Design review",
  workspace: "Acme Product",
  code: "kfr-wqda-plm",
  day: "Thu 17 Dec",
  start: "10:30",
  end: "11:12",
};

export const HOST = "Maya Chen";

export const PEOPLE = [
  { name: "Maya Chen", role: "host" as const, joined: "10:29", left: "11:12", span: "43 min" },
  { name: "Daniel Kim", role: "member" as const, joined: "10:30", left: "11:12", span: "42 min" },
  { name: "Priya Shah", role: "member" as const, joined: "10:31", left: "11:10", span: "39 min" },
  { name: "Sam Okafor", role: "member" as const, joined: "10:38", left: "11:12", span: "34 min" },
];

export const NOTES = [
  { who: "Maya Chen", at: "10:36", body: "Most drop-off happens at the workspace step, not at sign-up." },
  { who: "Daniel Kim", at: "10:41", body: "Try the shorter flow with three teams before everyone else." },
  { who: "Priya Shah", at: "10:58", body: "Support wants a heads-up a day before it ships." },
];

export const DECISIONS = [
  { who: "Maya Chen", at: "10:47", body: "Ship the new onboarding to all teams on Monday." },
  { who: "Daniel Kim", at: "11:05", body: "Keep the old flow behind a setting for two weeks." },
];

export const TASKS = [
  { title: "Update the onboarding checklist", who: "Priya Shah", due: "Mon 21 Dec", overdue: false },
  { title: "Tell support about the release", who: "Daniel Kim", due: "Fri 18 Dec", overdue: false },
  { title: "Turn off the old flow", who: "Maya Chen", due: "Fri 1 Jan", overdue: false },
];

export const CHAT = [
  { who: "Daniel Kim", at: "10:39", body: "Dropping the funnel link in a sec." },
  { who: "Priya Shah", at: "10:40", body: "Can you share your screen?" },
];

export const WORKSPACES = {
  "Acme Product": {
    role: "owner",
    members: [
      { name: "Maya Chen", email: "maya@acme.example", role: "owner", joined: "3 Mar" },
      { name: "Daniel Kim", email: "daniel@acme.example", role: "admin", joined: "3 Mar" },
      { name: "Priya Shah", email: "priya@acme.example", role: "member", joined: "11 Apr" },
      { name: "Sam Okafor", email: "sam@acme.example", role: "member", joined: "2 Sep" },
    ],
    figures: { members: 4, held: 14, decisions: 23, open: 5 },
    ahead: [
      { month: "Dec", day: 21, title: "Weekly planning", when: "09:00 · in 6 days" },
      { month: "Dec", day: 22, title: "Onboarding launch check", when: "15:00 · in 7 days" },
    ],
    activity: [
      { kind: "decision" as const, who: "Maya Chen", at: "10:47", title: "Ship the new onboarding to all teams on Monday." },
      { kind: "task" as const, who: "Maya Chen", at: "10:52", title: "Update the onboarding checklist" },
      { kind: "meeting" as const, at: "10:30", title: "Design review" },
      { kind: "member" as const, at: "09:12", title: "Sam Okafor joined Acme Product" },
    ],
  },
  "Design Team": {
    role: "member",
    members: [
      { name: "Priya Shah", email: "priya@studio.example", role: "owner", joined: "8 Jan" },
      { name: "Lena Park", email: "lena@studio.example", role: "admin", joined: "8 Jan" },
      { name: "Maya Chen", email: "maya@acme.example", role: "member", joined: "20 Jun" },
    ],
    figures: { members: 3, held: 9, decisions: 11, open: 2 },
    ahead: [{ month: "Dec", day: 16, title: "Type review", when: "11:00 · tomorrow" }],
    activity: [
      { kind: "note" as const, who: "Lena Park", at: "16:20", title: "Body size settles at 15px; headings stay on the 1.25 scale." },
      { kind: "meeting" as const, at: "16:00", title: "Type review prep" },
      { kind: "member" as const, at: "11:04", title: "Maya Chen joined Design Team" },
    ],
  },
} as const;

export type WorkspaceName = keyof typeof WORKSPACES;
