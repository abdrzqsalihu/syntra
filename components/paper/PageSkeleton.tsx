import { Skeleton } from "@/components/ui/bits";

/** Generic page loading state: header bars, then panels at real proportions. */
export default function PageSkeleton({ rows = 6, wide = false }: { rows?: number; wide?: boolean }) {
  return (
    <div className="mx-auto flex w-full max-w-[1480px] flex-col gap-5" role="status" aria-label="Loading">
      <div>
        <Skeleton className="h-3 w-32" />
        <Skeleton className="mt-3 h-8 w-64" />
        <Skeleton className="mt-2 h-3.5 w-80 max-w-full" />
      </div>
      <div className={wide ? "grid gap-3 xl:grid-cols-[minmax(0,1fr)_368px]" : "grid gap-3"}>
        <div className="rounded-panel border border-hairline bg-sheet p-3">
          {Array.from({ length: rows }).map((_, i) => (
            <div key={i} className="flex items-center gap-4 rounded-2xl px-3 py-3.5" style={{ opacity: 1 - i * 0.1 }}>
              <Skeleton className="h-10 w-10 rounded-full" />
              <div className="flex-1">
                <Skeleton className="h-3.5 w-[min(22rem,60%)]" />
                <Skeleton className="mt-2 h-3 w-[min(12rem,40%)]" />
              </div>
              <Skeleton className="h-6 w-20 rounded-full" />
            </div>
          ))}
        </div>
        {wide && <Skeleton className="hidden h-[420px] rounded-panel xl:block" />}
      </div>
    </div>
  );
}
