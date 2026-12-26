import { describe, expect, it, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import type { Ball } from '@krikbuzz/shared';
import { OfflineBanner } from '@krikbuzz/ui';
import { readOfflineSnapshot, saveOfflineSnapshot } from '../logic/offlineCache';

function makeBall(seq: number): Ball {
  return {
    matchId: 'demo',
    round: 1,
    seq,
    innings: 1,
    over: Math.floor((seq - 1) / 6),
    ball: ((seq - 1) % 6) + 1,
    legal: true,
    runs: 4,
    extras: { type: null, runs: 0 },
    wicket: null,
    batter: 'V. Kohli',
    bowler: 'P. Cummins',
    ts: '2026-01-01T00:00:00.000Z',
  };
}

describe('offlineCache & OfflineBanner', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('persists at most 60 recent balls and computed scoreboard, and reads them back', () => {
    const balls = Array.from({ length: 75 }, (_, i) => makeBall(i + 1));
    saveOfflineSnapshot('demo', balls, '2026-01-01T00:05:00.000Z');

    const snapshot = readOfflineSnapshot('demo');
    expect(snapshot).not.toBeNull();
    expect(snapshot?.balls).toHaveLength(60);
    expect(snapshot?.balls[0]?.seq).toBe(16);
    expect(snapshot?.balls[59]?.seq).toBe(75);
    expect(snapshot?.scoreboard.runs).toBe(300);
    expect(snapshot?.updatedAt).toBe('2026-01-01T00:05:00.000Z');
  });

  it('renders OfflineBanner with relative time or fallback message', () => {
    const twoMinAgo = new Date(Date.now() - 125_000).toISOString();
    const { rerender } = render(<OfflineBanner lastUpdated={twoMinAgo} />);
    expect(screen.getByRole('status')).toHaveTextContent(
      /Offline - showing last known score from 2m ago/
    );

    rerender(<OfflineBanner lastUpdated={null} />);
    expect(screen.getByRole('status')).toHaveTextContent(/Offline - reconnecting automatically/);
  });
});
