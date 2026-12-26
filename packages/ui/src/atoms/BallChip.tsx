import type { Ball } from '@krikbuzz/shared';
import { cn } from '../lib/utils';

export function formatBallLabel(ball: Ball): string {
  if (ball.wicket) return 'W';
  if (ball.extras.type === 'wide') return 'wd';
  if (ball.extras.type === 'noball') return 'nb';
  if (ball.extras.type === 'bye') return `${ball.runs}b`;
  if (ball.extras.type === 'legbye') return `${ball.runs}lb`;
  return String(ball.runs);
}

export function BallChip({
  ball,
  className,
}: {
  ball: Ball;
  className?: string;
}) {
  const label = formatBallLabel(ball);
  const isWicket = ball.wicket !== null;
  const isBoundary = ball.extras.type === null && (ball.runs === 4 || ball.runs === 6);
  const isExtra = ball.extras.type !== null;

  const tone = isWicket
    ? 'bg-[var(--danger)] text-[var(--danger-ink)] border-[var(--danger)] font-bold'
    : isBoundary
      ? 'bg-[var(--primary)] text-[var(--primary-ink)] border-[var(--primary)] font-bold'
      : isExtra
        ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--text-primary)]/50 border-dashed'
        : 'bg-[var(--bg-elevated)] text-[var(--text-primary)] border-[var(--border-subtle)]';

  return (
    <span
      className={cn(
        'inline-flex min-w-[28px] h-7 items-center justify-center rounded-md border px-1.5 text-xs tabular-nums',
        tone,
        className
      )}
    >
      {label}
    </span>
  );
}
