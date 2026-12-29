"use client";

import { useUser } from "@clerk/nextjs";
import { ArrowRight, Copy, DoorOpen, Link2, Lock, ShieldCheck, Users } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";

import { ensurePersonalRoom } from "@/actions/meeting.actions";
import PageSkeleton from "@/components/paper/PageSkeleton";
import { Avatar, PageHeader, Panel, PanelHeader, Pill } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { pulse, useEntrance } from "@/lib/motion";

/**
 * Your room: a permanent meeting with your name on it. The left panel is a
 * preview of the room itself on the studio surface; the right explains
 * the link and how people get in.
 */
export default function PersonalRoomPage() {
  const router = useRouter();
  const { user, isLoaded } = useUser();
  const { toast } = useToast();
  const [opening, setOpening] = useState(false);
  // The room's permanent short code (created once, never changes).
  const [code, setCode] = useState<string | null>(null);
  useEffect(() => {
    if (!isLoaded || !user) return;
    ensurePersonalRoom()
      .then((r) => setCode(r.code))
      .catch(() => setCode(null));
  }, [isLoaded, user]);
  const stage = useRef<HTMLDivElement>(null);
  const copyBtn = useRef<HTMLButtonElement>(null);
  const scope = useEntrance<HTMLDivElement>([isLoaded]);


  if (!isLoaded || !user) return <PageSkeleton rows={3} wide />;

  const name = user.fullName || user.username || "You";
  const link = `${(process.env.NEXT_PUBLIC_BASE_URL || window.location.origin).replace(/\/+$/, "")}/meeting/${code ?? "…"}`;

  const open = async () => {
    setOpening(true);
    try {
      const room = await ensurePersonalRoom();
      router.push(`/meeting/${room.code}`);
    } catch (e) {
      console.error(e);
      toast({ title: "Couldn't open your room", description: "Try again in a moment.", variant: "destructive" });
      setOpening(false);
    }
  };

  const copy = async () => {
    await navigator.clipboard.writeText(link);
    pulse(copyBtn.current);
    toast({ title: "Room link copied" });
  };

  return (
    <div ref={scope} className="mx-auto flex w-full max-w-[1480px] flex-col gap-5">
      <PageHeader
        title="Your room"
        subtitle="A permanent meeting link that's always yours. No scheduling needed."
        actions={
          <Button onClick={open} disabled={opening}>
            <DoorOpen /> {opening ? "Opening…" : "Open room"}
          </Button>
        }
      />

      <div className="grid grid-cols-[minmax(0,1fr)] gap-3 xl:grid-cols-[minmax(0,1fr)_400px]">
        <Panel data-enter className="p-2">
          <div ref={stage} className="surface-studio group relative flex min-h-[320px] flex-col sm:aspect-[16/9] overflow-hidden rounded-[18px] bg-canvas p-6 sm:p-8">
            <div className="relative flex items-center justify-between">
              <Pill tone="ok">
                <span className="h-1.5 w-1.5 rounded-full bg-ok" /> Always open
              </Pill>
              <span className="font-mono text-[11.5px] text-content-3">/meeting/{code ?? "…"}</span>
            </div>
            <div className="relative m-auto flex flex-col items-center text-center">
              <span className="rounded-full p-1.5 ring-1 ring-white/10">
                <Avatar name={name} src={user.imageUrl} size={96} />
              </span>
              <p className="mt-5 text-[22px] font-bold tracking-head text-content">{user.firstName ? `${user.firstName}'s room` : "Your room"}</p>
              <p className="mt-1 text-[13px] text-content-2">You check your camera and mic in the lobby first.</p>
              <div className="mt-6 flex flex-wrap justify-center gap-2">
                <Button onClick={open} disabled={opening} size="lg">
                  {opening ? "Opening…" : "Enter room"} <ArrowRight />
                </Button>
                <Button variant="soft" size="lg" onClick={copy}>
                  <Copy /> Copy link
                </Button>
              </div>
            </div>
          </div>
        </Panel>

        <div className="flex flex-col gap-3">
          <Panel data-enter>
            <PanelHeader icon={<Link2 />} title="Room link" subtitle="Share it once; it never changes" />
            <div className="px-5 pb-5">
              <div className="flex items-center gap-2 rounded-full bg-sunken py-1.5 pl-4 pr-1.5 ring-1 ring-inset ring-hairline">
                <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-content-2">{link.replace(/^https?:\/\//, "")}</span>
                <button ref={copyBtn} onClick={copy} className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-signal text-signal-on" aria-label="Copy room link">
                  <Copy className="h-3.5 w-3.5" strokeWidth={2} />
                </button>
              </div>
              <p className="mt-3 text-[12px] text-content-3">
                Room code <span className="font-mono text-content-2">{code ?? "…"}</span>
              </p>
            </div>
          </Panel>

          <Panel data-enter className="p-5">
            <p className="text-[14px] font-bold text-content">How people get in</p>
            <ul className="mt-4 flex flex-col gap-4">
              {[
                { icon: Users, t: "They open your link", d: "Signed in or as a guest with just a name." },
                { icon: ShieldCheck, t: "They knock", d: "You see a request in the room and choose who comes in." },
                { icon: Lock, t: "It stays private", d: "Notes and recordings from your room aren't shared to a workspace." },
              ].map((s) => (
                <li key={s.t} className="flex gap-3">
                  <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full ring-1 ring-inset ring-hairline-strong">
                    <s.icon className="h-4 w-4 text-content-2" strokeWidth={1.8} />
                  </span>
                  <span>
                    <span className="block text-[13px] font-bold text-content">{s.t}</span>
                    <span className="block text-[12.5px] text-content-3">{s.d}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      </div>
    </div>
  );
}
