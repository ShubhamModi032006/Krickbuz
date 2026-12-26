import type { BatterStats } from '@krikbuzz/shared';
import { PlayerAvatar } from '../atoms/PlayerAvatar';

export function BatterCard({ batters }: { batters: readonly BatterStats[] }) {
  const active = batters.filter((b) => !b.out).slice(-2);

  return (
    <section
      aria-label="Current batters"
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2.5"
    >
      <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
        Batters
      </h2>
      {active.length === 0 ? (
        <p className="text-xs text-[var(--text-secondary)]">Waiting for batters...</p>
      ) : (
        <div className="space-y-2.5">
          {active.map((b) => {
            const srPct = Math.min(100, Math.round((b.strikeRate / 200) * 100));
            return (
              <div key={b.name} className="space-y-1">
                <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
                  <div className="flex items-center gap-2 min-w-0">
                    <PlayerAvatar name={b.name} size="sm" />
                    <span className="font-semibold truncate">{b.name}</span>
                  </div>
                  <span className="text-[var(--text-secondary)] shrink-0">
                    <strong className="text-[var(--text-primary)]">{b.runs}</strong> ({b.ballsFaced}b · {b.fours}x4 · {b.sixes}x6 · SR {b.strikeRate})
                  </span>
                </div>
                <div className="h-1 w-full rounded-full bg-[var(--bg-elevated)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--primary)]"
                    style={{ width: `${srPct}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
