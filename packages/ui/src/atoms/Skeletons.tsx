import { Skeleton } from '../primitives/Skeleton';

export function ScoreboardSkeleton() {
  return (
    <section
      role="status"
      aria-label="Scoreboard loading"
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3"
    >
      <div className="flex justify-between">
        <Skeleton className="h-4 w-36" />
        <Skeleton className="h-4 w-24" />
      </div>
      <Skeleton className="h-10 w-48" />
      <Skeleton className="h-4 w-64" />
    </section>
  );
}

export function FeedSkeleton() {
  return (
    <div role="status" aria-label="Loading ball feed" className="space-y-2.5">
      {[1, 2, 3, 4].map((n) => (
        <Skeleton key={n} className="h-16 w-full" />
      ))}
    </div>
  );
}

export function PanelSkeleton() {
  return (
    <div role="status" aria-label="Loading panel" className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-12 w-full" />
      <Skeleton className="h-12 w-full" />
    </div>
  );
}
