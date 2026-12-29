"use client";

import { ArrowRight, BellRing, CalendarDays, Download } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import { getMyEntitlements } from "@/actions/billing.actions";
import { disconnectCalendar, getCalendarStatus, type CalendarStatus } from "@/actions/calendar.actions";
import { getPushSettings, removePushSubscription, savePushSubscription, sendTestPush, setPushCategory, type PushSettings } from "@/actions/push.actions";
import ExportButton from "@/components/settings/ExportButton";
import { Panel, PanelHeader, Pill } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import type { PushCategory } from "@/lib/notification-text";

const PROVIDER_NAME = { google: "Google Calendar", microsoft: "Outlook" } as const;

const CALENDAR_RESULT: Record<string, { title: string; description?: string; bad?: boolean }> = {
  connected: { title: "Calendar connected", description: "New and rescheduled meetings now go into it, and invitees get its invitation." },
  declined: { title: "Calendar access wasn't granted", description: "Nothing was connected. Try again and allow access to your calendar.", bad: true },
  upgrade: { title: "Calendar integration is part of Pro and Team", bad: true },
  unavailable: { title: "That calendar isn't available yet", bad: true },
  error: { title: "Couldn't connect that calendar", description: "The provider didn't finish the sign-in. Try again in a moment.", bad: true },
};

function UpgradeLink({ children = "See plans" }: { children?: React.ReactNode }) {
  return (
    <Link href="/settings?upgrade=pro#billing" className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-content-2 hover:text-content">
      {children} <ArrowRight className="h-3.5 w-3.5" />
    </Link>
  );
}

/** Google / Outlook: one connected calendar drives invitations, updates and busy times. */
export function CalendarPanel() {
  const { toast } = useToast();
  const params = useSearchParams();
  const [status, setStatus] = useState<CalendarStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"google" | "microsoft" | null>(null);

  const load = () =>
    getCalendarStatus()
      .then((s) => {
        setStatus(s);
        setFailed(false);
      })
      .catch(() => setFailed(true));

  useEffect(() => {
    void load();
    const r = params.get("calendar");
    if (r && CALENDAR_RESULT[r]) {
      const c = CALENDAR_RESULT[r];
      toast({ title: c.title, description: c.description, variant: c.bad ? "destructive" : undefined });
      // Don't repeat the message on refresh.
      const url = new URL(window.location.href);
      url.searchParams.delete("calendar");
      window.history.replaceState(null, "", url.toString());
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const disconnect = async (p: "google" | "microsoft") => {
    setBusy(p);
    try {
      await disconnectCalendar(p);
      toast({ title: `${PROVIDER_NAME[p]} disconnected`, description: "Events already created stay in your calendar. New invitations go by email." });
      setConfirm(null);
      await load();
    } catch {
      toast({ title: "Couldn't disconnect", description: "Try again in a moment.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const connected = status?.providers.find((p) => p.status === "connected");

  return (
    <Panel data-enter id="calendar">
      <PanelHeader icon={<CalendarDays />} title="Calendar" subtitle="Scheduled meetings go into your calendar and invitees get its invitation" />
      <div className="flex flex-col gap-2 px-5 pb-5">
        {!status && !failed && <p className="text-[12.5px] text-content-3">Loading…</p>}
        {failed && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-[12.5px] text-content-3">Calendar status couldn&apos;t be loaded.</p>
            <Button size="sm" variant="soft" onClick={() => void load()}>
              Try again
            </Button>
          </div>
        )}
        {status && !status.allowed && (
          <div className="flex flex-col gap-1.5 pb-1">
            <p className="text-[12.5px] leading-relaxed text-content-3">
              Calendar integration is part of Pro and Team. On your plan, invitees get an email with a calendar file they can add, and updates when you reschedule or cancel.
            </p>
            <UpgradeLink>Upgrade to connect a calendar</UpgradeLink>
          </div>
        )}
        {status?.allowed && (
          <p className="pb-1 text-[12.5px] leading-relaxed text-content-3">
            {connected
              ? "Meetings you schedule are added to your primary calendar; the calendar sends invitations and updates. Busy times show when you pick a slot."
              : "Connect one calendar. Meetings go on its primary calendar, and its busy times show when you schedule."}
          </p>
        )}
        {status?.providers.map((p) => (
          <div key={p.provider} className="rounded-2xl bg-sunken p-4 ring-1 ring-inset ring-hairline">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-[13.5px] font-bold text-content">
                  {PROVIDER_NAME[p.provider]}
                  {p.status === "connected" && <Pill tone="ok">Connected</Pill>}
                  {p.status === "revoked" && <Pill tone="warn">Needs reconnecting</Pill>}
                </p>
                <p className="truncate text-[12px] text-content-3">
                  {p.status === "connected"
                    ? (p.accountEmail ?? "Connected")
                    : p.status === "revoked"
                      ? "Access was removed or expired. Invitations go by email until you reconnect."
                      : p.available
                        ? "Not connected"
                        : "Not set up on this server yet"}
                </p>
              </div>
              {p.status === "connected" ? (
                confirm !== p.provider && (
                  <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => setConfirm(p.provider)}>
                    Disconnect
                  </Button>
                )
              ) : (
                p.available &&
                status.allowed &&
                (!connected || p.status === "revoked") && (
                  <Button size="sm" variant="soft" asChild>
                    <a href={`/api/calendar/${p.provider}/connect`}>{p.status === "revoked" ? "Reconnect" : "Connect"}</a>
                  </Button>
                )
              )}
            </div>
            {confirm === p.provider && (
              <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
                <p className="mr-auto text-[12.5px] text-content-2">Stop syncing? Existing events stay; new invitations go by email.</p>
                <Button size="sm" variant="danger" disabled={busy !== null} onClick={() => disconnect(p.provider)}>
                  {busy === p.provider ? "Disconnecting…" : "Disconnect"}
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirm(null)}>
                  Keep
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    </Panel>
  );
}

const CATEGORIES: { id: PushCategory; label: string }[] = [
  { id: "meetings", label: "Meetings: reminders, invitations, changes, recordings" },
  { id: "chat", label: "Meeting chat" },
  { id: "tasks", label: "Tasks given to you" },
  { id: "notes", label: "Notes and decisions" },
  { id: "workspace", label: "Workspace invitations and joins" },
  { id: "account", label: "Billing and account" },
];

function urlBase64ToUint8Array(base64: string) {
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob((base64 + padding).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

type DeviceState = "checking" | "unsupported" | "denied" | "off" | "on";

/** Browser push for this device, plus which kinds of notice to push. The in-app tray always has everything. */
export function PushPanel() {
  const { toast } = useToast();
  const [settings, setSettings] = useState<PushSettings | null>(null);
  const [device, setDevice] = useState<DeviceState>("checking");
  const [endpoint, setEndpoint] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  // Browser capabilities are only known on the client: decided after mount so server and client render the same first.
  useEffect(() => {
    getPushSettings()
      .then(setSettings)
      .catch(() => {});
    const supported = "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (!supported) return setDevice("unsupported");
    if (Notification.permission === "denied") return setDevice("denied");
    navigator.serviceWorker.ready
      .then((r) => r.pushManager.getSubscription())
      .then((s) => {
        setEndpoint(s?.endpoint ?? null);
        setDevice(s ? "on" : "off");
      })
      .catch(() => setDevice("off"));
  }, []);

  const enable = async () => {
    if (!settings?.publicKey) return;
    setBusy("enable");
    try {
      const permission = await Notification.requestPermission();
      if (permission !== "granted") {
        setDevice(permission === "denied" ? "denied" : "off");
        toast({ title: "Notifications weren't allowed", description: "You can allow them for Syntra in your browser's site settings.", variant: "destructive" });
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(settings.publicKey) });
      await savePushSubscription(sub.toJSON());
      setEndpoint(sub.endpoint);
      setDevice("on");
      setSettings((s) => (s ? { ...s, devices: s.devices + 1 } : s));
      toast({ title: "Notifications are on for this device" });
    } catch {
      toast({ title: "Couldn't turn on notifications", description: "Your browser refused the subscription. Try again, or use another browser.", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const disable = async () => {
    setBusy("disable");
    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.getSubscription();
      if (sub) {
        await removePushSubscription(sub.endpoint);
        await sub.unsubscribe();
      }
      setEndpoint(null);
      setDevice("off");
      setSettings((s) => (s ? { ...s, devices: Math.max(0, s.devices - 1) } : s));
    } catch {
      toast({ title: "Couldn't turn notifications off", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const test = async () => {
    if (!endpoint) return;
    setBusy("test");
    try {
      const r = await sendTestPush(endpoint);
      if (r === "sent") toast({ title: "Test sent", description: "It should appear in a few seconds." });
      else if (r === "unknown_device" || r === "failed") {
        setDevice("off");
        toast({ title: "This device isn't registered any more", description: "Turn notifications on again.", variant: "destructive" });
      } else toast({ title: "Push isn't set up on this server", variant: "destructive" });
    } finally {
      setBusy(null);
    }
  };

  const toggle = async (c: PushCategory, on: boolean) => {
    if (!settings) return;
    setSettings({ ...settings, preferences: { ...settings.preferences, [c]: on } });
    try {
      await setPushCategory(c, on);
    } catch {
      setSettings({ ...settings, preferences: { ...settings.preferences, [c]: !on } });
      toast({ title: "Couldn't save that", variant: "destructive" });
    }
  };

  const notConfigured = settings !== null && !settings.configured;
  const stateText: Record<DeviceState, string> = {
    checking: "Checking…",
    unsupported: "This browser can't show notifications. Installing Syntra as an app, or using Chrome, Edge, Firefox or Safari 16.4+, can.",
    denied: "Blocked in this browser. Allow notifications for this site in its settings, then reload.",
    off: "Off",
    on: "On",
  };

  return (
    <Panel data-enter id="push">
      <PanelHeader icon={<BellRing />} title="Browser notifications" subtitle="Everything also stays in the notification tray" />
      <div className="flex flex-col gap-3 px-5 pb-5">
        {notConfigured ? (
          <p className="text-[12.5px] leading-relaxed text-content-3">
            Browser notifications aren&apos;t set up on this server yet. Everything still arrives in the notification tray and, for meetings, by email.
          </p>
        ) : (
          <>
            <div className="rounded-2xl bg-sunken p-4 ring-1 ring-inset ring-hairline">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-bold text-content">This device</p>
                  <p className="text-[12px] leading-relaxed text-content-3">{stateText[device]}</p>
                </div>
                <div className="flex shrink-0 gap-2">
                  {device === "on" && (
                    <Button size="sm" variant="ghost" disabled={busy !== null} onClick={test}>
                      {busy === "test" ? "Sending…" : "Send a test"}
                    </Button>
                  )}
                  {(device === "on" || device === "off") && (
                    <Button size="sm" variant={device === "on" ? "ghost" : "soft"} disabled={busy !== null || !settings} onClick={device === "on" ? disable : enable}>
                      {busy === "enable" ? "Turning on…" : busy === "disable" ? "Turning off…" : device === "on" ? "Turn off" : "Turn on"}
                    </Button>
                  )}
                </div>
              </div>
              {settings && settings.devices > (device === "on" ? 1 : 0) && (
                <p className="mt-2 text-[12px] text-content-3">
                  Also on {settings.devices - (device === "on" ? 1 : 0)} other {settings.devices - (device === "on" ? 1 : 0) === 1 ? "device" : "devices"}.
                </p>
              )}
            </div>
            {settings && (
              <fieldset className="flex flex-col gap-2.5">
                <legend className="mb-1 text-[12px] font-semibold text-content-2">Send me</legend>
                {CATEGORIES.map((c) => (
                  <label key={c.id} className="flex cursor-pointer items-center justify-between gap-4 px-1">
                    <span className="text-[13px] text-content-2">{c.label}</span>
                    <Switch checked={settings.preferences[c.id]} onCheckedChange={(on) => toggle(c.id, on)} aria-label={c.label} />
                  </label>
                ))}
              </fieldset>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

/** Personal export (personal meetings, notes, tasks, chat) and where account deletion lives. */
export function DataPanel() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  useEffect(() => {
    getMyEntitlements()
      .then((e) => setAllowed(e.export))
      .catch(() => setAllowed(false));
  }, []);

  return (
    <Panel data-enter id="data">
      <PanelHeader icon={<Download />} title="Your data" subtitle="Export what's yours, or delete your account" />
      <div className="flex flex-col gap-3 px-5 pb-5">
        <div className="rounded-2xl bg-sunken p-4 ring-1 ring-inset ring-hairline">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[13.5px] font-bold text-content">Personal export</p>
              <p className="text-[12px] leading-relaxed text-content-3">
                A ZIP of your personal meetings with their notes, decisions, tasks, chat and attendance, as CSV and JSON. Recordings are listed, not included.
              </p>
            </div>
            {allowed && <ExportButton href="/api/export/personal" fallbackName="syntra-personal-export.zip" />}
          </div>
          {allowed === false && (
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
              <p className="text-[12px] text-content-3">Export is part of Pro and Team.</p>
              <UpgradeLink />
            </div>
          )}
        </div>
        <p className="text-[12.5px] leading-relaxed text-content-3">
          Delete your account from <a href="#account" className="font-semibold text-content-2 hover:text-content">Account → Security</a>. Upcoming personal meetings are
          cancelled and invitees told; your personal meetings and recordings are deleted; workspaces you own pass to an admin, or the longest-standing member.{" "}
          <Pill tone="muted">Permanent</Pill>
        </p>
      </div>
    </Panel>
  );
}
