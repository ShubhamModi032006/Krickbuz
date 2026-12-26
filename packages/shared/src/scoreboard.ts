import type { Ball, BatterStats, BowlerStats, Scoreboard } from './schemas.js';

export function formatOvers(legalBalls: number): string {
  const completedOvers = Math.floor(legalBalls / 6);
  const ballsInOver = legalBalls % 6;
  return `${completedOvers}.${ballsInOver}`;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function scoreboard(balls: readonly Ball[], innings?: 1 | 2, round?: number): Scoreboard {
  const targetRound =
    round ?? (balls.length > 0 ? (balls[balls.length - 1]!.round ?? 1) : 1);
  const roundBalls = balls.filter((b) => (b.round ?? 1) === targetRound);

  const targetInnings: 1 | 2 =
    innings ??
    (roundBalls.length > 0 ? roundBalls[roundBalls.length - 1]!.innings : 1);

  const inningsBalls = roundBalls.filter((b) => b.innings === targetInnings);

  let totalRuns = 0;
  let totalWickets = 0;
  let legalBalls = 0;

  const batterMap = new Map<
    string,
    { runs: number; ballsFaced: number; fours: number; sixes: number; out: boolean }
  >();
  const bowlerMap = new Map<
    string,
    { legalBalls: number; runsConceded: number; wickets: number }
  >();

  for (const b of inningsBalls) {
    totalRuns += b.runs;
    if (b.legal) {
      legalBalls += 1;
    }
    if (b.wicket !== null) {
      totalWickets += 1;
    }

    // Batter stats
    let batterEntry = batterMap.get(b.batter);
    if (!batterEntry) {
      batterEntry = { runs: 0, ballsFaced: 0, fours: 0, sixes: 0, out: false };
      batterMap.set(b.batter, batterEntry);
    }

    // Wides do NOT count as balls faced; no-balls DO count as balls faced
    if (b.extras.type !== 'wide') {
      batterEntry.ballsFaced += 1;
    }

    // Batter only gets credited for runs off the bat (not wides, byes, legbyes, or the 1-run noball penalty)
    const batRuns =
      b.extras.type === 'wide' || b.extras.type === 'bye' || b.extras.type === 'legbye'
        ? 0
        : b.extras.type === 'noball'
          ? Math.max(0, b.runs - b.extras.runs)
          : b.runs;

    batterEntry.runs += batRuns;
    if (batRuns === 4) {
      batterEntry.fours += 1;
    } else if (batRuns === 6) {
      batterEntry.sixes += 1;
    }

    if (b.wicket !== null) {
      if (b.wicket.playerOut === b.batter) {
        batterEntry.out = true;
      } else {
        let outBatter = batterMap.get(b.wicket.playerOut);
        if (!outBatter) {
          outBatter = { runs: 0, ballsFaced: 0, fours: 0, sixes: 0, out: true };
          batterMap.set(b.wicket.playerOut, outBatter);
        } else {
          outBatter.out = true;
        }
      }
    }

    // Bowler stats
    let bowlerEntry = bowlerMap.get(b.bowler);
    if (!bowlerEntry) {
      bowlerEntry = { legalBalls: 0, runsConceded: 0, wickets: 0 };
      bowlerMap.set(b.bowler, bowlerEntry);
    }

    if (b.legal) {
      bowlerEntry.legalBalls += 1;
    }

    // Byes and leg-byes are not charged to the bowler; wides and no-balls are
    if (b.extras.type !== 'bye' && b.extras.type !== 'legbye') {
      bowlerEntry.runsConceded += b.runs;
    }

    if (b.wicket !== null && b.wicket.kind !== 'runout') {
      bowlerEntry.wickets += 1;
    }
  }

  const runRate = legalBalls > 0 ? round2(totalRuns / (legalBalls / 6)) : 0;

  const batters: BatterStats[] = Array.from(batterMap.entries()).map(([name, s]) => ({
    name,
    runs: s.runs,
    ballsFaced: s.ballsFaced,
    fours: s.fours,
    sixes: s.sixes,
    strikeRate: s.ballsFaced > 0 ? round2((s.runs / s.ballsFaced) * 100) : 0,
    out: s.out,
  }));

  const bowlers: BowlerStats[] = Array.from(bowlerMap.entries()).map(([name, s]) => ({
    name,
    legalBalls: s.legalBalls,
    overs: formatOvers(s.legalBalls),
    runsConceded: s.runsConceded,
    wickets: s.wickets,
    economy: s.legalBalls > 0 ? round2(s.runsConceded / (s.legalBalls / 6)) : 0,
  }));

  const lastBall = inningsBalls.length > 0 ? inningsBalls[inningsBalls.length - 1]! : null;
  const currentOverIndex = lastBall ? lastBall.over : 0;
  const currentOver = lastBall
    ? inningsBalls.filter((b) => b.over === currentOverIndex)
    : [];

  return {
    innings: targetInnings,
    runs: totalRuns,
    wickets: totalWickets,
    legalBalls,
    overs: formatOvers(legalBalls),
    runRate,
    batters,
    bowlers,
    currentOver,
    lastBall,
  };
}
