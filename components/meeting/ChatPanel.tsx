"use client";

import { useCall } from "@stream-io/video-react-sdk";
import { Send } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { listMessages, sendMessage } from "@/actions/chat.actions";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type Message = { id: string; authorName: string; body: string; createdAt: Date };

/**
 * In-meeting / post-call chat, scoped to this one meeting -- part of
 * continuity (Technical Specification), not the deferred persistent
 * workspace-discussion feature. A plain polled list, independent of the
 * video call itself so it never touches call state.
 */
export default function ChatPanel() {
  const call = useCall();
  const [messages, setMessages] = useState<Message[]>([]);
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  const meetingId = call?.id;

  useEffect(() => {
    if (!meetingId) return;
    let cancelled = false;
    const poll = async () => {
      const rows = await listMessages(meetingId);
      if (!cancelled) setMessages(rows);
    };
    poll();
    const t = setInterval(poll, 3000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [meetingId]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ block: "end" });
  }, [messages.length]);

  const send = async () => {
    if (!meetingId || !body.trim()) return;
    setBusy(true);
    try {
      const res = await sendMessage({ meetingId, body: body.trim() });
      if (res.ok) {
        setBody("");
        const rows = await listMessages(meetingId);
        setMessages(rows);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex-1 space-y-3 overflow-y-auto px-1 py-2">
        {messages.length === 0 && <p className="text-sm text-white/50">No messages yet.</p>}
        {messages.map((m) => (
          <div key={m.id}>
            <p className="text-xs font-semibold text-white/70">{m.authorName}</p>
            <p className="text-sm">{m.body}</p>
          </div>
        ))}
        <div ref={bottomRef} />
      </div>
      <div className="flex gap-2 pt-2">
        <Input
          value={body}
          onChange={(e) => setBody(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              send();
            }
          }}
          placeholder="Message everyone"
          className="border border-gray-900/80 bg-dark-3/80 focus-visible:ring-0 focus-visible:ring-offset-0"
        />
        <Button variant="accent" size="sm" disabled={busy || !body.trim()} onClick={send} aria-label="Send message">
          <Send size={16} />
        </Button>
      </div>
    </div>
  );
}
