import { describe, expect, it } from 'vitest';
import { formatOvers, scoreboard, type Ball } from '@krikbuzz/shared';

function makeBall(overrides: Partial<Ball> = {}): Ball {
  return {
    matchId: 'demo',
    round: 1,
    seq: 1,
    innings: 1,
    over: 0,
    ball: 1,
    legal: true,
    runs: 0,
    extras: { type: null, runs: 0 },
    wicket: null,
    batter: 'R. Sharma',
    bowler: 'M. Starc',
    ts: '2026-01-01T00:00:00.000Z',
    ...overrides,
  };
}

describe('scoreboard() pure function', () => {
  it('returns zeroed scoreboard with 0 run rate when no balls exist', () => {
    const sb = scoreboard([]);
    expect(sb).toEqual({
      innings: 1,
      runs: 0,
      wickets: 0,
      legalBalls: 0,
      overs: '0.0',
      runRate: 0,
      batters: [],
      bowlers: [],
      currentOver: [],
      lastBall: null,
    });
  });

  it('formats 17 legal balls as "2.5" and calculates run rate', () => {
    const balls: Ball[] = [];
    for (let i = 0; i < 17; i++) {
      balls.push(
        makeBall({
          seq: i + 1,
          over: Math.floor(i / 6),
          ball: (i % 6) + 1,
          runs: i === 0 ? 4 : 1,
        })
      );
    }
    const sb = scoreboard(balls);
    expect(sb.legalBalls).toBe(17);
    expect(sb.overs).toBe('2.5');
    expect(sb.runs).toBe(20);
    // 20 / (17 / 6) = 7.0588 -> 7.06
    expect(sb.runRate).toBe(7.06);
    expect(sb.currentOver).toHaveLength(5);
  });

  it('handles wides: adds runs, not legal, no ball faced, charged to bowler', () => {
    const balls = [
      makeBall({
        seq: 1,
        over: 0,
        ball: 0,
        legal: false,
        runs: 1,
        extras: { type: 'wide', runs: 1 },
      }),
      makeBall({
        seq: 2,
        over: 0,
        ball: 1,
        legal: true,
        runs: 4,
      }),
    ];

    const sb = scoreboard(balls);
    expect(sb.runs).toBe(5);
    expect(sb.legalBalls).toBe(1);
    expect(sb.overs).toBe('0.1');
    expect(sb.batters[0]).toEqual({
      name: 'R. Sharma',
      runs: 4,
      ballsFaced: 1,
      fours: 1,
      sixes: 0,
      strikeRate: 400,
      out: false,
    });
    expect(sb.bowlers[0]).toEqual({
      name: 'M. Starc',
      legalBalls: 1,
      overs: '0.1',
      runsConceded: 5,
      wickets: 0,
      economy: 30,
    });
  });

  it('handles no-balls: adds total runs, not legal, counts ball faced, bat runs credited', () => {
    const balls = [
      makeBall({
        seq: 1,
        over: 0,
        ball: 0,
        legal: false,
        runs: 7,
        extras: { type: 'noball', runs: 1 },
      }),
    ];

    const sb = scoreboard(balls);
    expect(sb.runs).toBe(7);
    expect(sb.legalBalls).toBe(0);
    expect(sb.overs).toBe('0.0');
    expect(sb.runRate).toBe(0);
    expect(sb.batters[0]).toEqual({
      name: 'R. Sharma',
      runs: 6,
      ballsFaced: 1,
      fours: 0,
      sixes: 1,
      strikeRate: 600,
      out: false,
    });
    expect(sb.bowlers[0]).toEqual({
      name: 'M. Starc',
      legalBalls: 0,
      overs: '0.0',
      runsConceded: 7,
      wickets: 0,
      economy: 0,
    });
  });

  it('handles byes and leg-byes: legal balls, not credited to batter or bowler', () => {
    const balls = [
      makeBall({
        seq: 1,
        over: 0,
        ball: 1,
        legal: true,
        runs: 2,
        extras: { type: 'bye', runs: 2 },
      }),
      makeBall({
        seq: 2,
        over: 0,
        ball: 2,
        legal: true,
        runs: 1,
        extras: { type: 'legbye', runs: 1 },
      }),
    ];

    const sb = scoreboard(balls);
    expect(sb.runs).toBe(3);
    expect(sb.legalBalls).toBe(2);
    expect(sb.batters[0]?.runs).toBe(0);
    expect(sb.batters[0]?.ballsFaced).toBe(2);
    expect(sb.bowlers[0]?.runsConceded).toBe(0);
    expect(sb.bowlers[0]?.legalBalls).toBe(2);
  });

  it('rolls over overs cleanly on 6th legal ball and tracks wickets', () => {
    const balls: Ball[] = [];
    for (let i = 1; i <= 6; i++) {
      balls.push(
        makeBall({
          seq: i,
          over: 0,
          ball: i,
          legal: true,
          runs: i === 6 ? 0 : 1,
          wicket: i === 6 ? { kind: 'bowled', playerOut: 'R. Sharma' } : null,
        })
      );
    }
    balls.push(
      makeBall({
        seq: 7,
        over: 1,
        ball: 1,
        legal: true,
        runs: 2,
        batter: 'V. Kohli',
        bowler: 'J. Hazlewood',
      })
    );

    const sb = scoreboard(balls);
    expect(sb.overs).toBe('1.1');
    expect(sb.wickets).toBe(1);
    expect(sb.currentOver).toHaveLength(1);
    expect(sb.currentOver[0]?.over).toBe(1);
    expect(sb.batters.find((b) => b.name === 'R. Sharma')?.out).toBe(true);
    expect(sb.bowlers.find((b) => b.name === 'M. Starc')?.wickets).toBe(1);
  });

  it('does not mutate input array or ball objects', () => {
    const ball = makeBall({ seq: 1, runs: 4 });
    const input = [ball];
    Object.freeze(input);
    Object.freeze(ball);
    Object.freeze(ball.extras);

    const sb = scoreboard(input);
    expect(sb.runs).toBe(4);
    expect(formatOvers(6)).toBe('1.0');
  });
});
