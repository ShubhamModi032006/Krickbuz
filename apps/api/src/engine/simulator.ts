import type { Ball, BallExtras, BallWicket, WicketKind } from '@krikbuzz/shared';

export const DEMO_MATCH_ID = 'demo';
export const DEMO_TEAMS: [string, string] = ['India', 'Australia'];

export const TEAM_LINEUPS: Record<1 | 2, { batters: readonly string[]; bowlers: readonly string[] }> = {
  1: {
    batters: [
      'R. Sharma',
      'Y. Jaiswal',
      'V. Kohli',
      'S. Yadav',
      'R. Pant',
      'H. Pandya',
      'R. Jadeja',
      'A. Patel',
      'K. Yadav',
      'J. Bumrah',
      'M. Siraj',
    ],
    bowlers: ['M. Starc', 'J. Hazlewood', 'P. Cummins', 'A. Zampa', 'G. Maxwell'],
  },
  2: {
    batters: [
      'T. Head',
      'M. Marsh',
      'S. Smith',
      'G. Maxwell',
      'M. Stoinis',
      'J. Inglis',
      'T. David',
      'P. Cummins',
      'M. Starc',
      'A. Zampa',
      'J. Hazlewood',
    ],
    bowlers: ['J. Bumrah', 'M. Siraj', 'H. Pandya', 'A. Patel', 'K. Yadav'],
  },
};

const WICKET_KINDS: readonly WicketKind[] = ['bowled', 'caught', 'lbw', 'runout', 'stumped'];

export interface SimState {
  matchId: string;
  round: number;
  innings: 1 | 2;
  over: number;
  legalBallsInOver: number;
  wickets: number;
  strikerIdx: number;
  nonStrikerIdx: number;
  nextBatterIdx: number;
  bowlerIdx: number;
  matchEnded: boolean;
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function nextRandom(): number {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createInitialSimState(matchId = DEMO_MATCH_ID, round = 1): SimState {
  return {
    matchId,
    round,
    innings: 1,
    over: 0,
    legalBallsInOver: 0,
    wickets: 0,
    strikerIdx: 0,
    nonStrikerIdx: 1,
    nextBatterIdx: 2,
    bowlerIdx: 0,
    matchEnded: false,
  };
}

export function deriveSimState(
  balls: readonly Ball[],
  matchId = DEMO_MATCH_ID,
  fallbackRound = 1
): SimState {
  if (balls.length === 0) {
    return createInitialSimState(matchId, fallbackRound);
  }

  const last = balls[balls.length - 1]!;
  const round = last.round ?? fallbackRound;
  const innings = last.innings;
  const inningsBalls = balls.filter(
    (b) => (b.round ?? round) === round && b.innings === innings
  );
  const wickets = inningsBalls.filter((b) => b.wicket !== null).length;

  let over = last.over;
  let legalBallsInOver = last.ball;
  if (last.legal && last.ball >= 6) {
    over += 1;
    legalBallsInOver = 0;
  }

  const inningsDone = wickets >= 10 || over >= 20;
  if (inningsDone) {
    if (innings === 1) {
      return {
        matchId,
        round,
        innings: 2,
        over: 0,
        legalBallsInOver: 0,
        wickets: 0,
        strikerIdx: 0,
        nonStrikerIdx: 1,
        nextBatterIdx: 2,
        bowlerIdx: 0,
        matchEnded: false,
      };
    }
    return {
      matchId,
      round,
      innings: 2,
      over,
      legalBallsInOver,
      wickets,
      strikerIdx: 0,
      nonStrikerIdx: 1,
      nextBatterIdx: Math.min(11, wickets + 2),
      bowlerIdx: over % 5,
      matchEnded: true,
    };
  }

  const batters = TEAM_LINEUPS[innings].batters;
  const strikerIdx = Math.max(0, batters.indexOf(last.batter));
  const nextBatterIdx = Math.min(11, wickets + 2);
  const nonStrikerIdx = strikerIdx === wickets ? Math.min(10, wickets + 1) : 0;

  return {
    matchId,
    round,
    innings,
    over,
    legalBallsInOver,
    wickets,
    strikerIdx,
    nonStrikerIdx: nonStrikerIdx === strikerIdx ? Math.min(10, strikerIdx + 1) : nonStrikerIdx,
    nextBatterIdx,
    bowlerIdx: over % TEAM_LINEUPS[innings].bowlers.length,
    matchEnded: false,
  };
}

export interface GeneratedBallResult {
  ball: Omit<Ball, 'seq' | 'ts'>;
  nextState: SimState;
}

export function nextBall(state: SimState, rng: () => number): GeneratedBallResult {
  const lineup = TEAM_LINEUPS[state.innings];
  const batter = lineup.batters[state.strikerIdx] ?? lineup.batters[0]!;
  const bowler = lineup.bowlers[state.bowlerIdx % lineup.bowlers.length]!;

  const roll = rng();

  let legal = true;
  let runs = 0;
  let extras: BallExtras = { type: null, runs: 0 };
  let wicket: BallWicket = null;
  let batRuns = 0;

  if (roll < 0.04) {
    legal = false;
    runs = 1;
    extras = { type: 'wide', runs: 1 };
  } else if (roll < 0.06) {
    legal = false;
    const nbRoll = rng();
    batRuns = nbRoll < 0.5 ? 0 : nbRoll < 0.8 ? 1 : nbRoll < 0.92 ? 4 : 6;
    extras = { type: 'noball', runs: 1 };
    runs = 1 + batRuns;
  } else {
    const outcomeRoll = rng();
    if (outcomeRoll < 0.04) {
      const kindIdx = Math.floor(rng() * WICKET_KINDS.length);
      const kind = WICKET_KINDS[kindIdx] ?? 'caught';
      wicket = { kind, playerOut: batter };
      runs = 0;
    } else if (outcomeRoll < 0.07) {
      const extraType = rng() < 0.5 ? 'bye' : 'legbye';
      const extraRuns = rng() < 0.75 ? 1 : 2;
      extras = { type: extraType, runs: extraRuns };
      runs = extraRuns;
    } else if (outcomeRoll < 0.42) {
      runs = 0;
    } else if (outcomeRoll < 0.74) {
      batRuns = 1;
      runs = 1;
    } else if (outcomeRoll < 0.86) {
      batRuns = 2;
      runs = 2;
    } else if (outcomeRoll < 0.88) {
      batRuns = 3;
      runs = 3;
    } else if (outcomeRoll < 0.95) {
      batRuns = 4;
      runs = 4;
    } else {
      batRuns = 6;
      runs = 6;
    }
  }

  const ballNumberInOver = legal ? state.legalBallsInOver + 1 : state.legalBallsInOver;

  const ball: Omit<Ball, 'seq' | 'ts'> = {
    matchId: state.matchId,
    round: state.round,
    innings: state.innings,
    over: state.over,
    ball: ballNumberInOver,
    legal,
    runs,
    extras,
    wicket,
    batter,
    bowler,
  };

  let nextWickets = state.wickets + (wicket ? 1 : 0);
  let nextStriker = state.strikerIdx;
  let nextNonStriker = state.nonStrikerIdx;
  let nextBatter = state.nextBatterIdx;

  if (wicket) {
    if (nextBatter < lineup.batters.length) {
      nextStriker = nextBatter;
      nextBatter += 1;
    }
  } else {
    const runningRuns = extras.type === 'bye' || extras.type === 'legbye' ? runs : batRuns;
    if (runningRuns % 2 === 1) {
      [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    }
  }

  let nextOver = state.over;
  let nextLegalBalls = ballNumberInOver;
  let nextBowler = state.bowlerIdx;

  if (legal && nextLegalBalls >= 6) {
    nextOver += 1;
    nextLegalBalls = 0;
    [nextStriker, nextNonStriker] = [nextNonStriker, nextStriker];
    nextBowler = (state.bowlerIdx + 1) % lineup.bowlers.length;
  }

  const inningsEnded = nextWickets >= 10 || nextOver >= 20;

  if (inningsEnded) {
    if (state.innings === 1) {
      return {
        ball,
        nextState: {
          matchId: state.matchId,
          round: state.round,
          innings: 2,
          over: 0,
          legalBallsInOver: 0,
          wickets: 0,
          strikerIdx: 0,
          nonStrikerIdx: 1,
          nextBatterIdx: 2,
          bowlerIdx: 0,
          matchEnded: false,
        },
      };
    }

    return {
      ball,
      nextState: {
        matchId: state.matchId,
        round: state.round,
        innings: 2,
        over: nextOver,
        legalBallsInOver: nextLegalBalls,
        wickets: nextWickets,
        strikerIdx: nextStriker,
        nonStrikerIdx: nextNonStriker,
        nextBatterIdx: nextBatter,
        bowlerIdx: nextBowler,
        matchEnded: true,
      },
    };
  }

  return {
    ball,
    nextState: {
      matchId: state.matchId,
      round: state.round,
      innings: state.innings,
      over: nextOver,
      legalBallsInOver: nextLegalBalls,
      wickets: nextWickets,
      strikerIdx: nextStriker,
      nonStrikerIdx: nextNonStriker,
      nextBatterIdx: nextBatter,
      bowlerIdx: nextBowler,
      matchEnded: false,
    },
  };
}
