import { memo } from 'react';
import { EmptyState } from '../atoms/EmptyState';
import { ErrorState } from '../atoms/ErrorState';
import { PlayerAvatar } from '../atoms/PlayerAvatar';
import { PanelSkeleton } from '../atoms/Skeletons';

export interface UiLeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictions: number;
  correct: number;
}

export const LeaderboardList = memo(function LeaderboardList({
  entries,
  me,
  currentUserId,
  loading,
  error,
  onRetry,
}: {
  entries: readonly UiLeaderboardEntry[];
  me?: UiLeaderboardEntry;
  currentUserId?: string;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
}) {
  if (loading) {
    return <PanelSkeleton />;
  }

  if (error) {
    return <ErrorState message={error} onRetry={onRetry} />;
  }

  return (
    <section
      aria-label="Leaderboard"
      className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4 space-y-3"
    >
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-bold">Leaderboard</h2>
        {me && (
          <span className="text-xs font-bold tabular-nums text-[var(--text-primary)]">
            Your rank: #{me.rank} ({me.points} pts)
          </span>
        )}
      </div>

      {entries.length === 0 ? (
        <EmptyState
          title="No predictions scored yet"
          description="Lock in a prediction before an over starts to climb the board."
        />
      ) : (
        <>
          {entries.length >= 3 && (
            <div className="grid grid-cols-3 gap-2">
              {entries.slice(0, 3).map((top) => (
                <div
                  key={top.userId}
                  className={`rounded-xl border p-2.5 text-center space-y-1 ${
                    top.rank === 1
                      ? 'border-[var(--primary)] bg-[var(--bg-elevated)]'
                      : 'border-[var(--border-subtle)] bg-[var(--bg-base)]'
                  }`}
                >
                  <span className="font-display text-lg font-extrabold tabular-nums">
                    #{top.rank}
                  </span>
                  <div className="flex justify-center">
                    <PlayerAvatar name={top.name} size="sm" />
                  </div>
                  <p className="text-xs font-semibold truncate">{top.name}</p>
                  <p className="text-xs font-bold tabular-nums">{top.points} pts</p>
                </div>
              ))}
            </div>
          )}

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm tabular-nums">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-secondary)]">
                  <th className="py-2 pr-2">Rank</th>
                  <th className="py-2 pr-2">Fan</th>
                  <th className="py-2 pr-2 text-right">Correct</th>
                  <th className="py-2 text-right">Points</th>
                </tr>
              </thead>
              <tbody>
                {entries.map((row) => {
                  const isMe = currentUserId === row.userId;
                  return (
                    <tr
                      key={row.userId}
                      className={`border-b border-[var(--border-subtle)]/50 ${
                        isMe ? 'bg-[var(--bg-elevated)] font-bold' : ''
                      }`}
                    >
                      <td className="py-2 pr-2">#{row.rank}</td>
                      <td className="py-2 pr-2 truncate max-w-[140px]">
                        {row.name}
                        {isMe && <span className="ml-1 text-[10px] underline">(You)</span>}
                      </td>
                      <td className="py-2 pr-2 text-right">{row.correct}</td>
                      <td className="py-2 text-right font-bold">{row.points}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
});
