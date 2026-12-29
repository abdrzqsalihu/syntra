"use client";

import { UserProfile, useClerk } from "@clerk/nextjs";
import { Bell, Keyboard, LogOut, Palette, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { setMeetingEmailsEnabled } from "@/actions/user-preferences.actions";
import BillingPanel from "@/components/billing/BillingPanel";
import { CalendarPanel, DataPanel, PushPanel } from "@/components/settings/SettingsExtras";
import { THEME_LABEL, useTheme, type ThemeChoice } from "@/components/shell/theme";
import { Kbd, PageHeader, Panel, PanelHeader } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useToast } from "@/hooks/use-toast";
import { pulse, useEntrance } from "@/lib/motion";
import { cn } from "@/lib/utils";
import { sweepTheme } from "@/lib/themeSweep";

/** A miniature Syntra window in each theme's colours, so you choose by looking. */
function Swatch({ choice, active, onPick }: { choice: ThemeChoice; active: boolean; onPick: (el: HTMLButtonElement) => void }) {
  const ref = useRef<HTMLButtonElement>(null);
  const dark = { floor: "#111116", panel: "#1B1A22", line: "#2A2832", text: "#F5F3F8", mute: "#383541" };
  const light = { floor: "#F7F6FA", panel: "#FFFFFF", line: "#E0DDE8", text: "#25222D", mute: "#E8E5F0" };
  const mini = (c: typeof dark, clip?: string) => (
    <div className="absolute inset-0 flex gap-1.5 p-2" style={{ background: c.floor, clipPath: clip }}>
      <div className="w-[26%] rounded-md p-1.5" style={{ background: "#1E1C26", outline: "1px solid #36323F", outlineOffset: -1 }}>
        <div className="h-2.5 w-2.5 rounded-[3px] bg-[#8F7CCE]" />
        <div className="mt-2 h-1 w-4/5 rounded-full bg-[#383541]" />
        <div className="mt-1 h-1 w-3/5 rounded-full bg-[#383541]" />
        <div className="mt-1 h-1 w-4/6 rounded-full bg-[#383541]" />
      </div>
      <div className="flex flex-1 flex-col gap-1.5">
        <div className="h-2 w-1/2 rounded-full" style={{ background: c.text, opacity: 0.85 }} />
        <div className="flex-1 rounded-md" style={{ background: "linear-gradient(150deg, rgba(143,124,206,.22), transparent 70%)", backgroundColor: c.panel, outline: `1px solid ${c.line}`, outlineOffset: -1 }} />
        <div className="flex h-5 gap-1.5">
          <div className="flex-1 rounded-md" style={{ background: c.panel, outline: `1px solid ${c.line}`, outlineOffset: -1 }} />
          <div className="flex-1 rounded-md" style={{ background: c.panel, outline: `1px solid ${c.line}`, outlineOffset: -1 }} />
        </div>
      </div>
    </div>
  );
  return (
    <button ref={ref} onClick={() => ref.current && onPick(ref.current)} aria-pressed={active} className="group text-left">
      <span className={cn("relative block aspect-[16/10] w-full overflow-hidden rounded-2xl ring-2 transition-[box-shadow]", active ? "ring-brand" : "ring-hairline group-hover:ring-hairline-strong")}>
        {choice === "dark" && mini(dark)}
        {choice === "light" && mini(light)}
        {choice === "system" && (
          <>
            {mini(light)}
            {mini(dark, "polygon(100% 0, 100% 100%, 0 100%)")}
          </>
        )}
      </span>
      <span className="mt-2.5 flex items-center gap-2 text-[13px] font-bold">
        <span className={cn("grid h-4 w-4 place-items-center rounded-full ring-2", active ? "ring-brand" : "ring-hairline-strong")}>
          {active && <span className="h-2 w-2 rounded-full bg-brand" />}
        </span>
        <span className={active ? "text-content" : "text-content-2"}>{THEME_LABEL[choice]}</span>
      </span>
    </button>
  );
}

const SHORTCUTS: { keys: string[]; what: string }[] = [
  { keys: ["⌘", "K"], what: "Quick actions and search" },
  { keys: ["/"], what: "Search" },
  { keys: ["["], what: "Collapse or expand the sidebar" },
  { keys: ["⌘", "1–9"], what: "Jump to a workspace" },
  { keys: ["⌘", "↵"], what: "Save a note, decision or message" },
  { keys: ["⌘", "D"], what: "Mute or unmute in a meeting" },
  { keys: ["⌘", "E"], what: "Camera on or off in a meeting" },
];

/** Clerk's profile, dressed in the current theme (variables need concrete colours, read from the live tokens). */
function useProfileAppearance(theme: ThemeChoice) {
  const [vars, setVars] = useState<Record<string, string> | null>(null);
  useEffect(() => {
    const read = () => {
      const cs = getComputedStyle(document.documentElement);
      const c = (n: string) => `rgb(${cs.getPropertyValue(n).trim().split(/\s+/).join(", ")})`;
      setVars({
        colorPrimary: c("--sy-signal"),
        colorBackground: c("--sy-sheet"),
        colorText: c("--sy-content"),
        colorTextSecondary: c("--sy-content-2"),
        colorInputBackground: c("--sy-sunken"),
        colorInputText: c("--sy-content"),
        colorNeutral: c("--sy-content"),
        colorDanger: c("--sy-danger"),
      });
    };
    read();
    const mq = window.matchMedia("(prefers-color-scheme: light)");
    mq.addEventListener("change", read);
    return () => mq.removeEventListener("change", read);
  }, [theme]);
  return vars;
}

export default function SettingsView({ initialEmails }: { initialEmails: boolean }) {
  const { toast } = useToast();
  const { signOut } = useClerk();
  const [theme] = useTheme();
  const [emails, setEmails] = useState(initialEmails);
  const scope = useEntrance<HTMLDivElement>([]);
  const vars = useProfileAppearance(theme);

  const toggleEmails = async (on: boolean) => {
    setEmails(on);
    try {
      await setMeetingEmailsEnabled(on);
      toast({ title: on ? "Meeting emails on" : "Meeting emails off" });
    } catch {
      setEmails(!on);
      toast({ title: "Couldn't save that", variant: "destructive" });
    }
  };

  return (
    <div ref={scope} className="mx-auto flex w-full max-w-[1480px] flex-col gap-5">
      <PageHeader title="Settings" subtitle="Appearance, plan, notifications and your account." />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="flex min-w-0 flex-col gap-3">
          <Panel data-enter>
            <PanelHeader icon={<Palette />} title="Appearance" subtitle="Meetings are always dark; choose how the rest of Syntra looks" />
            <div className="grid grid-cols-3 gap-4 px-5 pb-5">
              {(["dark", "light", "system"] as ThemeChoice[]).map((c) => (
                <Swatch
                  key={c}
                  choice={c}
                  active={theme === c}
                  onPick={(el) => {
                    sweepTheme(c, el);
                    pulse(el);
                  }}
                />
              ))}
            </div>
          </Panel>

          <BillingPanel owner={{ type: "user" }} />

          <Panel data-enter id="account">
            <PanelHeader icon={<UserRound />} title="Account" subtitle="Name, photo, email addresses, password and devices" />
            <div className="px-3 pb-3">
              {vars && (
                <UserProfile
                  routing="hash"
                  appearance={{
                    variables: { ...vars, borderRadius: "0.875rem", fontFamily: "var(--font-sans), system-ui, sans-serif" },
                    elements: {
                      rootBox: "!w-full",
                      cardBox: "!w-full !max-w-none !shadow-none !rounded-[18px] !border !border-hairline",
                      navbar: "!bg-sunken !border-r !border-hairline",
                      headerTitle: "!text-[1.2rem] !font-bold",
                      formButtonPrimary: "!rounded-full !bg-signal !shadow-none !normal-case !font-semibold",
                      footer: "!hidden",
                    },
                  }}
                />
              )}
            </div>
          </Panel>
        </div>

        <div className="flex flex-col gap-3">
          <Panel data-enter>
            <PanelHeader icon={<Bell />} title="Notifications" subtitle="Account and security email can't be turned off" />
            <label className="mx-5 mb-5 flex cursor-pointer items-start justify-between gap-4 rounded-2xl bg-sunken p-4 ring-1 ring-inset ring-hairline">
              <span>
                <span className="block text-[13.5px] font-bold text-content">Meeting emails</span>
                <span className="mt-1 block text-[12.5px] leading-relaxed text-content-3">Reminders 15 minutes before, missed meetings, and recordings when they&apos;re ready.</span>
              </span>
              <Switch checked={emails} onCheckedChange={toggleEmails} aria-label="Meeting emails" className="mt-0.5" />
            </label>
          </Panel>

          <PushPanel />
          <CalendarPanel />
          <DataPanel />

          <Panel data-enter>
            <PanelHeader icon={<Keyboard />} title="Keyboard shortcuts" subtitle="On Windows and Linux, use Ctrl for ⌘" />
            <dl className="px-5 pb-4">
              {SHORTCUTS.map((s) => (
                <div key={s.what} className="flex items-center justify-between gap-4 border-b border-hairline py-2.5 last:border-0">
                  <dt className="text-[13px] text-content-2">{s.what}</dt>
                  <dd className="flex shrink-0 gap-1">
                    {s.keys.map((k) => (
                      <Kbd key={k} className="h-6 min-w-6 px-1.5 text-[11px]">
                        {k}
                      </Kbd>
                    ))}
                  </dd>
                </div>
              ))}
            </dl>
          </Panel>

          <Panel data-enter className="flex items-center justify-between gap-4 p-5">
            <div>
              <p className="text-[13.5px] font-bold text-content">Sign out</p>
              <p className="text-[12px] text-content-3">Other devices stay signed in.</p>
            </div>
            <Button variant="danger" onClick={() => signOut({ redirectUrl: "/" })}>
              <LogOut /> Sign out
            </Button>
          </Panel>
        </div>
      </div>
    </div>
  );
}
