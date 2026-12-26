import type { BowlerStats } from '@krikbuzz/shared';
import { PlayerAvatar } from '../atoms/PlayerAvatar';

export function BowlerCard({ bowlers }: { bowlers: readonly BowlerStats[] }) {
  const current = bowlers[bowlers.length - 1];

  return (
    <section
      aria-label="Current bowler"
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 space-y-2"
    >
      <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
        Bowler
      </h2>
      {!current ? (
        <p className="text-xs text-[var(--text-secondary)]">Waiting for bowler...</p>
      ) : (
        <div className="flex items-center justify-between gap-2 text-xs tabular-nums">
          <div className="flex items-center gap-2 min-w-0">
            <PlayerAvatar name={current.name} size="sm" />
            <span className="font-semibold truncate">{current.name}</span>
          </div>
          <span className="text-[var(--text-secondary)] shrink-0">
            <strong className="text-[var(--text-primary)]">
              {current.overs}-{current.runsConceded}-{current.wickets}
            </strong>{' '}
            (Econ {current.economy})
          </span>
        </div>
      )}
    </section>
  );
}
