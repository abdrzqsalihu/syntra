"use client";

import { hasAudio, hasVideo, useCall, useCallStateHooks, type StreamVideoParticipant } from "@stream-io/video-react-sdk";
import { Mic, MicOff, MoreHorizontal, ShieldCheck, ShieldOff, UserMinus, Video, VideoOff, VolumeX } from "lucide-react";
import { useState } from "react";

import { setMeetingAdmin } from "@/actions/meeting.actions";
import { Avatar } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";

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

      <ul className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 py-2">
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

      <Dialog open={!!confirm} onOpenChange={(o) => !o && setConfirm(null)}>
        <DialogContent className="surface-studio">
          <DialogHeader>
            <DialogTitle>Remove {confirm?.name}?</DialogTitle>
            <DialogDescription>They&apos;ll be taken out of the call and can&apos;t rejoin this meeting with the same link.</DialogDescription>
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
