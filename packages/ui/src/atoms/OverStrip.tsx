import type { Ball } from '@krikbuzz/shared';
import { BallChip } from './BallChip';

export function OverStrip({ balls }: { balls: readonly Ball[] }) {
  return (
    <div className="flex flex-wrap items-center gap-1.5" aria-label="Current over deliveries">
      <span className="text-[11px] uppercase tracking-wider text-[var(--text-secondary)] mr-0.5">
        Over:
      </span>
      {balls.length === 0 ? (
        <span className="text-xs text-[var(--text-secondary)]">—</span>
      ) : (
        balls.map((b) => <BallChip key={b.seq} ball={b} />)
      )}
    </div>
  );
}
