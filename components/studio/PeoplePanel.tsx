"use client";

import { hasAudio, hasVideo, useCall, useCallStateHooks, type StreamVideoParticipant } from "@stream-io/video-react-sdk";
import { Bell, BellOff, Mic, MicOff, MoreHorizontal, ShieldCheck, ShieldOff, UserMinus, Video, VideoOff, VolumeX } from "lucide-react";
import { useEffect, useState } from "react";

import { setMeetingAdmin } from "@/actions/meeting.actions";
import { Avatar } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import DesktopAlerts from "@/components/ui/DesktopAlerts";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useToast } from "@/hooks/use-toast";
import type { AdmissionPerson } from "@/lib/admission";
import { clock } from "@/lib/format";
import { joinSoundOn, playKnock, setJoinSound } from "@/lib/knock-sound";
import { cn } from "@/lib/utils";

import { useAdmissions } from "./Admissions";
import { useMeetingRole } from "./Console";
import { useMeetingInfo } from "./MeetingContext";

/** Clerk ids look like "user_…"; guests are identified by their guest UUID. */
export const isGuestId = (id: string) => !id.startsWith("user_");

function StateIcon({ on, OnIcon, OffIcon, label }: { on: boolean; OnIcon: typeof Mic; OffIcon: typeof Mic; label: string }) {
  return (
    <span className={cn("grid h-8 w-8 place-items-center rounded-full", on ? "bg-tile text-content-2 ring-1 ring-inset ring-hairline" : "bg-danger/15 text-danger")} aria-label={label} title={label}>
      {on ? <OnIcon className="h-3.5 w-3.5" strokeWidth={1.9} /> : <OffIcon className="h-3.5 w-3.5" strokeWidth={1.9} />}
    </span>
  );
}

function RoleBadge({ role }: { role: "host" | "admin" | null }) {
  if (role === "host") return <span className="rounded-full px-2 py-0.5 text-[10.5px] font-bold bg-brand/20 text-content ring-1 ring-inset ring-brand/30">Host</span>;
  if (role === "admin")
    return (
      <span className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-bold text-content-2 ring-1 ring-inset ring-hairline-strong">
        <ShieldCheck className="h-3 w-3" strokeWidth={2} /> Admin
      </span>
    );
  return null;
}

const KIND = { guest: "Guest", account: "Syntra account", workspace: "Workspace member" } as const;

/** People who have asked to join and are still outside, until someone answers. */
function WaitingList() {
  const { knocks, answer } = useAdmissions();
  const [sound, setSound] = useState(true);
  useEffect(() => setSound(joinSoundOn()), []);
  const waiting = knocks.filter((k) => k.kind === "waiting");
  if (!waiting.length) return null;
  return (
    <section aria-label="Waiting to join" className="mx-2 mt-2 rounded-2xl bg-sunken p-2 ring-1 ring-inset ring-hairline">
      <div className="flex items-center justify-between gap-2 px-1.5 pb-1">
        <h3 className="text-[12.5px] font-bold text-content">Waiting to join · {waiting.length}</h3>
        <button
          onClick={() => {
            setSound(!sound);
            setJoinSound(!sound);
            if (!sound) playKnock();
          }}
          aria-pressed={sound}
          aria-label="Sound for join requests"
          title={sound ? "Sound on" : "Sound off"}
          className="grid h-8 w-8 place-items-center rounded-full text-content-3 transition-colors hover:text-content"
        >
          {sound ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
        </button>
      </div>
      <ul>
        {waiting.map((k) => {
          const { name, image, kind, previously, at } = k.person;
          return (
            <li key={k.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl px-1.5 py-2">
              <Avatar name={name} src={image} size={34} />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-bold text-content">{name}</span>
                <span className="block truncate text-[12px] text-content-3">
                  {previously === "removed" ? <span className="font-semibold text-warn">Removed earlier</span> : previously === "declined" ? "Turned down earlier" : KIND[kind]}
                  {at && <> · {clock(new Date(at))}</>}
                </span>
              </span>
              <span className="flex gap-1.5">
                <Button variant="soft" size="sm" onClick={() => answer(k, false)} aria-label={`Deny ${name}`}>
                  Deny
                </Button>
                <Button size="sm" onClick={() => answer(k, true)} aria-label={`Let ${name} in`}>
                  Let in
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
      <DesktopAlerts className="mx-1.5 mb-1 mt-1">Get desktop alerts for join requests</DesktopAlerts>
    </section>
  );
}

/** Where someone who was turned away stands now, in words. */
function standing(p: AdmissionPerson, here: boolean): string {
  const at = p.at ? ` ${clock(new Date(p.at))}` : "";
  if (p.state === "admitted") return here ? "Back in the meeting" : "Let back in, not here now";
  if (p.state === "restored") return "Can ask to join, hasn't asked yet";
  if (p.triedAt) return `Tried to come back ${clock(new Date(p.triedAt))}`;
  return p.state === "blocked" ? `Removed${at} · can't rejoin` : `Turned down${at} · can't ask again`;
}

/** Everyone removed or turned down in this meeting, and whether they may ask to come back. */
function TurnedAway({ here }: { here: Set<string> }) {
  const { turnedAway, setCanRejoin, busy } = useAdmissions();
  if (!turnedAway.length) return null;
  const out = turnedAway.filter((p) => p.state !== "admitted").length;
  return (
    <section aria-label="Removed participants" className="mt-2 border-t border-hairline px-2 pb-2 pt-3">
      <h3 className="px-2.5 text-[12.5px] font-bold text-content">Removed participants{out > 0 && ` · ${out}`}</h3>
      {out > 0 && <p className="px-2.5 pt-0.5 text-[12px] leading-snug text-content-3">They stay out until you let them ask again, and then wait for you to let them in.</p>}
      <ul className="mt-1">
        {turnedAway.map((p) => (
          <li key={p.id} className="flex items-center gap-3 rounded-2xl px-2.5 py-2.5">
            <Avatar name={p.name} src={p.image} size={34} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-bold text-content">{p.name}</span>
              <span className="block text-[12px] leading-snug text-content-3">
                {KIND[p.kind]} · {standing(p, here.has(p.id))}
              </span>
            </span>
            {p.state === "restored" && (
              <Button variant="soft" size="sm" disabled={busy === p.id} onClick={() => setCanRejoin(p.id, p.name, false)} aria-label={`Keep ${p.name} out`}>
                Keep out
              </Button>
            )}
            {(p.state === "blocked" || p.state === "declined") && (
              <Button variant="soft" size="sm" disabled={busy === p.id} onClick={() => setCanRejoin(p.id, p.name, true)} aria-label={`Let ${p.name} ask to join again`}>
                Let them ask
              </Button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * People in the call, with their meeting role (host / admin) and live mic and
 * camera state. The host and meeting admins get a per-person menu; every
 * action is enforced server-side against Stream membership, the menu only
 * offers what the viewer is actually allowed to do.
 */
export default function PeoplePanel() {
  const call = useCall();
  const { toast } = useToast();
  const { useParticipants, useCallMembers } = useCallStateHooks();
  const participants = useParticipants();
  const members = useCallMembers();
  const { isHost, canModerate, hostId } = useMeetingRole();
  const { moderation } = useMeetingInfo();
  const [confirm, setConfirm] = useState<{ id: string; name: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const roleOf = (userId: string): "host" | "admin" | null =>
    userId === hostId ? "host" : (members ?? []).some((m) => m.user_id === userId && m.role === "cohost") ? "admin" : null;

  // One row per person even if they're connected from two devices.
  const people = Array.from(new Map(participants.map((p) => [p.userId, p])).values()).sort((a, b) => {
    const rank = (p: StreamVideoParticipant) => (roleOf(p.userId) === "host" ? 0 : roleOf(p.userId) === "admin" ? 1 : p.isLocalParticipant ? 2 : 3);
    return rank(a) - rank(b) || (a.name || "").localeCompare(b.name || "");
  });

  const run = async (fn: () => Promise<unknown>, ok: string, fail: string) => {
    if (!call) return;
    setBusy(true);
    try {
      await fn();
      toast({ title: ok });
    } catch (e) {
      console.error(e);
      toast({ title: fail, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const adminCount = (members ?? []).filter((m) => m.role === "cohost").length;

  return (
    <div className="flex h-full flex-col">
      {canModerate && (
        <div className="flex items-center justify-between gap-2 border-b border-hairline px-4 pb-3">
          <p className="text-[12px] text-content-3">
            {isHost ? "You're the host" : "You're a meeting admin"}
            {adminCount > 0 && ` · ${adminCount} ${adminCount === 1 ? "admin" : "admins"}`}
          </p>
          <Button
            variant="soft"
            size="sm"
            disabled={busy}
            onClick={() => run(() => moderation.mute(call!.id, "all"), "Everyone was muted", "Couldn't mute everyone")}
          >
            <VolumeX /> Mute all
          </Button>
        </div>
      )}

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <WaitingList />
      <ul className="px-2 py-2">
        {people.map((p) => {
          const name = p.name || p.userId;
          const role = roleOf(p.userId);
          const audio = hasAudio(p);
          const video = hasVideo(p);
          const guest = isGuestId(p.userId);
          // What the viewer may do to this person (mirrors the server rules).
          const canMute = canModerate && !p.isLocalParticipant && audio && (role !== "host" || isHost);
          const canRemove = canModerate && !p.isLocalParticipant && role !== "host" && (isHost || role !== "admin");
          const canAppoint = isHost && !p.isLocalParticipant && role !== "host";
          const hasMenu = canMute || canRemove || canAppoint;

          return (
            <li key={p.sessionId} className="group flex items-center gap-3 rounded-2xl px-2.5 py-2.5 transition-colors hover:bg-content/[0.03]">
              <span className="relative">
                <Avatar name={name} src={p.image} size={38} />
                {p.isSpeaking && <span className="absolute -inset-[3px] animate-pulse rounded-full ring-2 ring-signal" aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-1.5">
                  <span className="truncate text-[13.5px] font-bold text-content">
                    {name}
                    {p.isLocalParticipant && <span className="font-semibold text-content-3"> (You)</span>}
                  </span>
                  <RoleBadge role={role} />
                </span>
                <span className="block text-[12px] text-content-3">{guest ? "Guest" : "Member"}</span>
              </span>
              <StateIcon on={audio} OnIcon={Mic} OffIcon={MicOff} label={audio ? "Mic on" : "Muted"} />
              <StateIcon on={video} OnIcon={Video} OffIcon={VideoOff} label={video ? "Camera on" : "Camera off"} />
              {hasMenu && (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button className="grid h-8 w-8 place-items-center rounded-full text-content-3 ring-1 ring-inset ring-hairline transition-colors hover:text-content data-[state=open]:text-content" aria-label={`Manage ${name}`}>
                      <MoreHorizontal className="h-4 w-4" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="surface-studio w-60">
                    <DropdownMenuLabel>{name}</DropdownMenuLabel>
                    {canMute && (
                      <DropdownMenuItem onSelect={() => run(() => moderation.mute(call!.id, p.userId), `${name} was muted`, "Couldn't mute them")}>
                        <MicOff /> Mute microphone
                      </DropdownMenuItem>
                    )}
                    {canAppoint &&
                      (role === "admin" ? (
                        <DropdownMenuItem onSelect={() => run(() => setMeetingAdmin(call!.id, p.userId, false), `${name} is no longer an admin`, "Couldn't change their role")}>
                          <ShieldOff /> Remove meeting admin
                        </DropdownMenuItem>
                      ) : (
                        <DropdownMenuItem onSelect={() => run(() => setMeetingAdmin(call!.id, p.userId, true), `${name} is now a meeting admin`, "Couldn't change their role")} className="h-auto items-start py-2">
                          <ShieldCheck className="mt-0.5" />
                          <span className="flex flex-col">
                            <span>Make meeting admin</span>
                            <span className="text-[11.5px] font-medium text-content-3">Can admit, mute and remove people</span>
                          </span>
                        </DropdownMenuItem>
                      ))}
                    {canRemove && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem tone="danger" onSelect={() => setConfirm({ id: p.userId, name })}>
                          <UserMinus /> Remove from meeting
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}
            </li>
          );
        })}
      </ul>
      <TurnedAway here={new Set(people.map((p) => p.userId))} />
      </div>

      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent className="surface-studio">
          <DialogHeader>
            <DialogTitle>Remove {confirm?.name}?</DialogTitle>
            <DialogDescription>They&apos;ll be taken out of the call and can&apos;t come back unless you let them ask to join again.</DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirm(null)}>
              Keep them
            </Button>
            <Button
              variant="danger-solid"
              disabled={busy}
              onClick={async () => {
                const target = confirm!;
                setConfirm(null);
                await run(() => moderation.remove(call!.id, target.id), `${target.name} was removed`, "Couldn't remove them");
              }}
            >
              Remove
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
