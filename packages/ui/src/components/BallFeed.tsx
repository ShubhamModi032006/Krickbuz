import { memo, useMemo, useState } from 'react';
import type { Ball } from '@krikbuzz/shared';
import { BallChip } from '../atoms/BallChip';
import { EmptyState } from '../atoms/EmptyState';
import { FeedSkeleton } from '../atoms/Skeletons';
import { Badge } from '../primitives/Badge';
import { Button } from '../primitives/Button';
import { Skeleton } from '../primitives/Skeleton';

export interface UiSummaryItem {
  matchId: string;
  round: number;
  innings: 1 | 2;
  headline: string;
  highlights: string[];
}

export function SummaryCard({ summary }: { summary: UiSummaryItem }) {
  return (
    <section
      aria-label={`Innings ${summary.innings} summary`}
      className="rounded-2xl border-2 border-[var(--primary)] bg-[var(--bg-surface)] p-4 space-y-2"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-[var(--text-primary)]">{summary.headline}</h3>
        <Badge variant="primary">Innings {summary.innings}</Badge>
      </div>
      <ul className="space-y-1 text-xs sm:text-sm list-disc list-inside text-[var(--text-secondary)]">
        {summary.highlights.map((h, i) => (
          <li key={i}>{h}</li>
        ))}
      </ul>
    </section>
  );
}

const BallItem = memo(function BallItem({ ball }: { ball: Ball }) {
  return (
    <article className="relative pl-4 border-l border-[var(--border-subtle)]">
      <span
        aria-hidden="true"
        className="absolute -left-[5px] top-4 h-2.5 w-2.5 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)]"
      />
      <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="text-xs font-bold tabular-nums text-[var(--text-secondary)] w-9 shrink-0">
              {ball.over}.{ball.ball}
            </span>
            <BallChip ball={ball} />
            <span className="text-xs sm:text-sm font-medium truncate">
              {ball.bowler} to {ball.batter}
            </span>
          </div>
          {ball.commentarySource && (
            <Badge variant="default" className="text-[10px] uppercase px-1.5 py-0">
              {ball.commentarySource === 'ai' ? 'AI' : 'auto'}
            </Badge>
          )}
        </div>

        {ball.commentary ? (
          <p className="mt-1.5 text-sm text-[var(--text-primary)] leading-snug">
            {ball.commentary}
          </p>
        ) : (
          <Skeleton role="status" aria-label="Loading commentary" className="mt-2 h-4 w-3/4" />
        )}
      </div>
    </article>
  );
});

export function BallFeed({
  balls,
  summaries,
  loading,
}: {
  balls: readonly Ball[];
  summaries: readonly UiSummaryItem[];
  loading?: boolean;
}) {
  const [limit, setLimit] = useState(150);

  const reversed = useMemo(() => [...balls].reverse(), [balls]);
  const visible = useMemo(() => reversed.slice(0, limit), [reversed, limit]);

  const overTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const b of balls) {
      const key = `${b.round}-${b.innings}-${b.over}`;
      totals.set(key, (totals.get(key) ?? 0) + b.runs);
    }
    return totals;
  }, [balls]);

  if (loading) {
    return <FeedSkeleton />;
  }

  return (
    <div className="space-y-3">
      {summaries.map((s) => (
        <SummaryCard key={`${s.round}-${s.innings}`} summary={s} />
      ))}

      {visible.length === 0 ? (
        <EmptyState
          title="No deliveries yet"
          description="Waiting for the first ball of this round."
        />
      ) : (
        <div className="space-y-2.5">
          {visible.map((ball, idx) => {
            const prev = idx > 0 ? visible[idx - 1] : undefined;
            const showSeparator =
              prev !== undefined && (prev.over !== ball.over || prev.innings !== ball.innings);
            const overKey = `${ball.round}-${ball.innings}-${ball.over}`;
            return (
              <div key={ball.seq} className="space-y-2">
                {showSeparator && (
                  <div className="flex items-center justify-between rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-elevated)] px-3 py-1.5 text-xs font-bold tabular-nums text-[var(--text-secondary)]">
                    <span>
                      End of Over {ball.over + 1} · Innings {ball.innings}
                    </span>
                    <span>{overTotals.get(overKey) ?? 0} runs</span>
                  </div>
                )}
                <BallItem ball={ball} />
              </div>
            );
          })}
        </div>
      )}

      {reversed.length > limit && (
        <Button
          variant="secondary"
          className="w-full"
          onClick={() => setLimit((l) => l + 150)}
        >
          Load earlier ({reversed.length - limit} more)
        </Button>
      )}
    </div>
  );
}
