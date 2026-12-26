import { memo, useEffect, useState } from 'react';
import type { Scoreboard } from '@krikbuzz/shared';
import { DigitRoll } from '../atoms/DigitRoll';
import { OverStrip } from '../atoms/OverStrip';
import { ScoreboardSkeleton } from '../atoms/Skeletons';
import { TeamBadge } from '../atoms/TeamBadge';
import { Badge } from '../primitives/Badge';

export interface ScoreHeaderProps {
  teams: [string, string];
  scoreboard: Scoreboard;
  round: number;
  loading?: boolean;
  collapsed?: boolean;
}

export const ScoreHeader = memo(function ScoreHeader({
  teams,
  scoreboard: sb,
  round,
  loading,
  collapsed = false,
}: ScoreHeaderProps) {
  const [flashKind, setFlashKind] = useState<'boundary' | 'wicket' | null>(null);

  const lastSeq = sb.lastBall?.seq ?? 0;
  const lastIsWicket = sb.lastBall?.wicket !== null && sb.lastBall?.wicket !== undefined;
  const lastIsBoundary =
    sb.lastBall !== null &&
    sb.lastBall.extras.type === null &&
    (sb.lastBall.runs === 4 || sb.lastBall.runs === 6);

  useEffect(() => {
    if (!lastSeq) return;
    if (lastIsWicket) {
      setFlashKind('wicket');
    } else if (lastIsBoundary) {
      setFlashKind('boundary');
    } else {
      return;
    }
    const t = setTimeout(() => setFlashKind(null), 850);
    return () => clearTimeout(t);
  }, [lastSeq, lastIsWicket, lastIsBoundary]);

  if (loading) {
    return <ScoreboardSkeleton />;
  }

  const battingTeam = sb.innings === 1 ? teams[0] : teams[1];
  const bowlingTeam = sb.innings === 1 ? teams[1] : teams[0];

  return (
    <section
      aria-label="Live scoreboard"
      className={`rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3 sm:p-4 transition-all ${
        flashKind === 'wicket'
          ? 'animate-wicket border-[var(--danger)]'
          : flashKind === 'boundary'
            ? 'animate-boundary border-[var(--primary)]'
            : ''
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <TeamBadge name={battingTeam} size={collapsed ? 'sm' : 'md'} />
          <div className="min-w-0">
            <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)] truncate">
              {battingTeam} <span className="text-[var(--text-secondary)] font-normal">vs</span> {bowlingTeam}
            </p>
            {!collapsed && (
              <p className="text-[11px] text-[var(--text-secondary)]">
                Round {round} · Innings {sb.innings}
              </p>
            )}
          </div>
        </div>

        <Badge variant="default" className="tabular-nums">
          CRR {sb.runRate.toFixed(2)}
        </Badge>
      </div>

      <div className="mt-2.5 flex flex-wrap items-baseline justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <span
            className={`font-display font-extrabold tabular-nums tracking-tight leading-none ${
              collapsed ? 'text-2xl' : 'text-4xl sm:text-5xl'
            }`}
          >
            <DigitRoll value={sb.runs} />/<DigitRoll value={sb.wickets} />
          </span>
          <span className="text-sm sm:text-base font-semibold tabular-nums text-[var(--text-secondary)]">
            ({sb.overs} ov)
          </span>
        </div>

        {!collapsed && <OverStrip balls={sb.currentOver} />}
      </div>
    </section>
  );
});
