import { SearchX } from "lucide-react";
import Link from "next/link";

import { Empty, Panel } from "@/components/ui/bits";
import { Button } from "@/components/ui/button";

export default function NotFound() {
  return (
    <Panel className="mx-auto mt-10 max-w-[560px]">
      <Empty
        icon={<SearchX />}
        title="We couldn't find that"
        body="This page doesn't exist, or it belongs to a workspace you're not part of."
        actions={
          <>
            <Button asChild>
              <Link href="/dashboard">Go to dashboard</Link>
            </Button>
            <Button asChild variant="soft">
              <Link href="/meetings">All meetings</Link>
            </Button>
          </>
        }
        className="py-14"
      />
    </Panel>
  );
}
