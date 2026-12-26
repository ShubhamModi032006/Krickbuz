import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, MatchCard, PanelSkeleton } from '@krikbuzz/ui';
import { api, ApiError, type MatchSummary } from '../lib/api';
import { AppLayout } from './AppLayout';

const FEATURES = [
  { title: 'Sub-second Feed', desc: 'Gap-free WebSocket replay with automatic reconnect.' },
  { title: 'Over Predictions', desc: 'Lock in run buckets before each over and climb the board.' },
  { title: 'AI Commentary', desc: 'Instant ball-by-ball lines grounded in delivery data.' },
  { title: 'Ask the Match', desc: 'Natural-language stats Q&A with strict number validation.' },
];

export function MatchesPage() {
  const [matches, setMatches] = useState<MatchSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadMatches = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getMatches();
      setMatches(res.matches);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load matches.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadMatches();
  }, [loadMatches]);

  const featured = matches.find((m) => m.id === 'demo') ?? matches[0];

  return (
    <AppLayout>
      <div className="space-y-6">
        <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-5 sm:p-6 grid gap-5 lg:grid-cols-12 items-center">
          <div className="lg:col-span-7 space-y-2">
            <p className="text-xs font-bold uppercase tracking-widest text-[var(--text-secondary)]">
              Live Cricket Match Centre
            </p>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold uppercase tracking-tight">
              Every Ball. Zero Missed Moments.
            </h1>
            <p className="text-sm text-[var(--text-secondary)] max-w-xl">
              Follow the live scoreboard, predict every over, chat with fans, and ask grounded questions about the match.
            </p>
          </div>

          <div className="lg:col-span-5">
            {loading ? (
              <PanelSkeleton />
            ) : featured ? (
              <MatchCard
                id={featured.id}
                teams={featured.teams}
                status={featured.status}
                score={featured.score}
                renderLink={({ to, className, children }) => (
                  <Link to={to} className={className}>
                    {children}
                  </Link>
                )}
              />
            ) : null}
          </div>
        </section>

        <section aria-label="Highlights" className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div
              key={f.title}
              className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-1"
            >
              <h2 className="text-sm font-bold">{f.title}</h2>
              <p className="text-xs text-[var(--text-secondary)]">{f.desc}</p>
            </div>
          ))}
        </section>

        <section aria-label="All matches" className="space-y-3">
          <h2 className="text-base font-bold">All Matches</h2>
          {loading ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <PanelSkeleton />
              <PanelSkeleton />
            </div>
          ) : error ? (
            <ErrorState message={error} onRetry={() => void loadMatches()} />
          ) : matches.length === 0 ? (
            <EmptyState
              title="No matches available"
              description="Check back soon for the next live fixture."
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {matches.map((m) => (
                <MatchCard
                  key={m.id}
                  id={m.id}
                  teams={m.teams}
                  status={m.status}
                  score={m.score}
                  renderLink={({ to, className, children }) => (
                    <Link to={to} className={className}>
                      {children}
                    </Link>
                  )}
                />
              ))}
            </div>
          )}
        </section>
      </div>
    </AppLayout>
  );
}
