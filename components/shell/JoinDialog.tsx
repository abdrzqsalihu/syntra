"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { parseMeetingLink } from "@/lib/format";

export default function JoinDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const router = useRouter();
  const [value, setValue] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!open) return;
    setValue("");
    setError(false);
  }, [open]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const id = parseMeetingLink(value);
    if (!id) {
      setError(true);
      return;
    }
    onOpenChange(false);
    router.push(`/meeting/${id}`);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <form onSubmit={submit} className="grid gap-5">
          <DialogHeader>
            <DialogTitle>Join with a link</DialogTitle>
            <DialogDescription>Paste the invite link, or just the meeting code at the end of it.</DialogDescription>
          </DialogHeader>
          <div className="grid gap-1.5">
            <Input
              autoFocus
              value={value}
              onChange={(e) => {
                setValue(e.target.value);
                setError(false);
              }}
              placeholder="https://…/meeting/…"
              aria-label="Meeting link or code"
              aria-invalid={error}
              className="font-mono text-[13px] md:text-[13px]"
            />
            {error && <p className="text-[13px] text-danger">That doesn&apos;t look like a meeting link.</p>}
          </div>
          <DialogFooter>
            <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!value.trim()}>
              Continue to lobby
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
