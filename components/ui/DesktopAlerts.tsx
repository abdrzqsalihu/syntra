"use client";

import { Bell } from "lucide-react";
import { useEffect, useState } from "react";

import { cn } from "@/lib/utils";

/** Offers browser notifications, only while the browser hasn't been told either way. */
export default function DesktopAlerts({ children, className }: { children: React.ReactNode; className?: string }) {
  const [ask, setAsk] = useState(false);
  useEffect(() => setAsk("Notification" in window && Notification.permission === "default"), []);
  if (!ask) return null;
  return (
    <button
      onClick={() =>
        Notification.requestPermission()
          .then((p) => setAsk(p === "default"))
          .catch(() => {})
      }
      className={cn("flex items-center gap-2 rounded-full bg-sunken px-3 py-1.5 text-left text-[11.5px] font-semibold text-content-2 ring-1 ring-inset ring-hairline hover:text-content", className)}
    >
      <Bell className="h-3.5 w-3.5 shrink-0" /> {children}
    </button>
  );
}
