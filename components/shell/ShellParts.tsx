"use client";

import { useClerk, useUser } from "@clerk/nextjs";
import { ArrowUpRight, CalendarPlus, Check, Link2, LogOut, Plus, Settings, Zap } from "lucide-react";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";

import { Avatar } from "@/components/ui/bits";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

import { useShell } from "./ShellProvider";
import { THEME_LABEL, useTheme, type ThemeChoice } from "./theme";

/** "Working in" switcher: personal or one of your workspaces. The trigger is supplied by the caller. */
export function ContextSwitcher({
  trigger,
  side = "bottom",
  align = "start",
}: {
  trigger: ReactNode;
  side?: "bottom" | "right" | "top";
  align?: "start" | "end";
}) {
  const router = useRouter();
  const { workspaces, workspace, setWorkspaceId } = useShell();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent side={side} align={align} className="w-64">
        <DropdownMenuLabel>Working in</DropdownMenuLabel>
        <DropdownMenuItem onSelect={() => setWorkspaceId(null)}>
          <span className="flex-1">Personal</span>
          {!workspace && <Check className="!text-mint" />}
        </DropdownMenuItem>
        {workspaces.map((w) => (
          <DropdownMenuItem
            key={w.id}
            onSelect={() => {
              setWorkspaceId(w.id);
              router.push(`/workspaces/${w.id}`);
            }}
          >
            <span className="flex-1 truncate">{w.name}</span>
            {workspace?.id === w.id ? <Check className="!text-mint" /> : <span className="text-[11px] font-semibold capitalize text-content-3">{w.role}</span>}
          </DropdownMenuItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push("/workspaces")}>
          <span className="flex-1">All workspaces</span>
          <ArrowUpRight />
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => router.push("/workspaces?new=1")}>
          <Plus />
          New workspace
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** The persistent "create" menu in the chrome -- its triggers are Soft Violet (brand), not Electric Violet, so they don't compete with a page's own Start/Join action. */
export function NewMeetingMenu({
  trigger,
  align = "start",
  side = "bottom",
}: {
  trigger: ReactNode;
  align?: "start" | "end" | "center";
  side?: "bottom" | "right" | "top";
}) {
  const { startNow, openSchedule, openJoin, workspace } = useShell();
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent side={side} align={align} className="min-w-[16rem]">
        <DropdownMenuItem onSelect={() => startNow()} className="h-auto items-start py-2">
          <Zap className="mt-0.5" />
          <span className="flex flex-col">
            <span>Start now</span>
            <span className="text-[12px] text-content-3">{workspace ? `In ${workspace.name}` : "Personal"} · straight to the room</span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={openSchedule} className="h-auto items-start py-2">
          <CalendarPlus className="mt-0.5" />
          <span className="flex flex-col">
            <span>Schedule…</span>
            <span className="text-[12px] text-content-3">Pick a time, share the link</span>
          </span>
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={openJoin} className="h-auto items-start py-2">
          <Link2 className="mt-0.5" />
          <span className="flex flex-col">
            <span>Join with a link…</span>
            <span className="text-[12px] text-content-3">Someone else&apos;s meeting</span>
          </span>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function useDisplayName() {
  const { user } = useUser();
  const name = user?.fullName || user?.username || user?.primaryEmailAddress?.emailAddress || "You";
  return { user, name };
}

/** Account: who you are, appearance, settings, sign out. */
export function AccountMenu({
  trigger,
  side = "top",
  align = "start",
}: {
  trigger: ReactNode;
  side?: "top" | "bottom" | "right";
  align?: "start" | "end";
}) {
  const { signOut } = useClerk();
  const router = useRouter();
  const { user, name } = useDisplayName();
  const [theme, setTheme] = useTheme();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>{trigger}</DropdownMenuTrigger>
      <DropdownMenuContent side={side} align={align} className="w-64">
        <div className="flex items-center gap-2.5 px-2 pb-2 pt-1.5">
          <Avatar name={name} src={user?.imageUrl} size={32} />
          <div className="min-w-0">
            <p className="truncate text-[13px] font-medium">{name}</p>
            <p className="truncate text-[12px] text-content-3">{user?.primaryEmailAddress?.emailAddress}</p>
          </div>
        </div>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Appearance</DropdownMenuLabel>
        <DropdownMenuRadioGroup value={theme} onValueChange={(v) => setTheme(v as ThemeChoice)}>
          {(["dark", "light", "system"] as ThemeChoice[]).map((t) => (
            <DropdownMenuRadioItem key={t} value={t} onSelect={(e) => e.preventDefault()}>
              {THEME_LABEL[t]}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem onSelect={() => router.push("/settings")}>
          <Settings />
          Settings
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={() => signOut({ redirectUrl: "/" })}>
          <LogOut />
          Sign out
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
