import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { scoreboard, type Ball } from '@krikbuzz/shared';
import { ScoreHeader } from '@krikbuzz/ui';

describe('ScoreHeader & shared scoreboard parity', () => {
  it('renders legal-ball overs (2.5) and text labels for wide, no-ball, and wicket chips', () => {
    const balls: Ball[] = [];
    for (let i = 1; i <= 17; i++) {
      balls.push({
        matchId: 'demo',
        round: 1,
        seq: i,
        innings: 1,
        over: Math.floor((i - 1) / 6),
        ball: ((i - 1) % 6) + 1,
        legal: true,
        runs: i === 1 ? 4 : 1,
        extras: { type: null, runs: 0 },
        wicket: i === 17 ? { kind: 'bowled', playerOut: 'R. Sharma' } : null,
        batter: 'R. Sharma',
        bowler: 'M. Starc',
        ts: '2026-01-01T00:00:00.000Z',
      });
    }
    balls.push({
      matchId: 'demo',
      round: 1,
      seq: 18,
      innings: 1,
      over: 2,
      ball: 5,
      legal: false,
      runs: 1,
      extras: { type: 'wide', runs: 1 },
      wicket: null,
      batter: 'V. Kohli',
      bowler: 'M. Starc',
      ts: '2026-01-01T00:00:01.000Z',
    });
    balls.push({
      matchId: 'demo',
      round: 1,
      seq: 19,
      innings: 1,
      over: 2,
      ball: 5,
      legal: false,
      runs: 2,
      extras: { type: 'noball', runs: 1 },
      wicket: null,
      batter: 'V. Kohli',
      bowler: 'M. Starc',
      ts: '2026-01-01T00:00:02.000Z',
    });

    const sb = scoreboard(balls, 1, 1);
    expect(sb.overs).toBe('2.5');
    expect(sb.runs).toBe(23);
    expect(sb.wickets).toBe(1);

    render(<ScoreHeader teams={['India', 'Australia']} scoreboard={sb} round={1} />);
    expect(screen.getByText('23')).toBeInTheDocument();
    expect(screen.getAllByText('1').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('(2.5 ov)')).toBeInTheDocument();
    expect(screen.getByText('wd')).toBeInTheDocument();
    expect(screen.getByText('nb')).toBeInTheDocument();
    expect(screen.getByText('W')).toBeInTheDocument();
  });
});
