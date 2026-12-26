import type { ReactNode } from 'react';
import { LiveDot } from '../atoms/LiveDot';
import { TeamBadge } from '../atoms/TeamBadge';
import { Badge } from '../primitives/Badge';

export interface UiMatchCardProps {
  id: string;
  teams: [string, string];
  status: 'live' | 'completed' | 'upcoming';
  score: {
    runs: number;
    wickets: number;
    overs: string;
    runRate: number;
  };
  renderLink: (props: { to: string; className?: string; children: ReactNode }) => ReactNode;
}

export function MatchCard({ id, teams, status, score, renderLink }: UiMatchCardProps) {
  return renderLink({
    to: `/match/${id}`,
    className:
      'block rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 transition-colors hover:border-[var(--primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--primary)]',
    children: (
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-bold uppercase tracking-wider text-[var(--text-secondary)]">
            {id === 'demo' ? 'Featured Match' : 'Match'}
          </span>
          <Badge variant={status === 'live' ? 'primary' : 'default'} className="uppercase">
            <LiveDot active={status === 'live'} />
            {status}
          </Badge>
        </div>

        <div className="flex items-center gap-3">
          <TeamBadge name={teams[0]} size="md" />
          <div className="min-w-0 flex-1">
            <h2 className="text-base sm:text-lg font-bold truncate">
              {teams[0]} vs {teams[1]}
            </h2>
            <p className="font-display text-2xl sm:text-3xl font-extrabold tabular-nums leading-tight mt-0.5">
              {score.runs}/{score.wickets}{' '}
              <span className="font-sans text-xs sm:text-sm font-normal text-[var(--text-secondary)]">
                ({score.overs} ov · RR {score.runRate.toFixed(2)})
              </span>
            </p>
          </div>
          <TeamBadge name={teams[1]} size="md" />
        </div>

        <p className="text-xs font-bold uppercase tracking-wider text-[var(--text-primary)]">
          Open Match Centre →
        </p>
      </div>
    ),
  });
}
