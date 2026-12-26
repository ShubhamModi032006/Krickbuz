import type { Ball, PredictionBucket, Scoreboard } from '@krikbuzz/shared';

export const FIXTURE_TEAMS: [string, string] = ['India', 'Australia'];

export const FIXTURE_BALLS: Ball[] = [
  {
    matchId: 'demo',
    round: 1,
    seq: 1,
    innings: 1,
    over: 0,
    ball: 1,
    legal: true,
    runs: 4,
    extras: { type: null, runs: 0 },
    wicket: null,
    batter: 'R. Sharma',
    bowler: 'M. Starc',
    commentary: '0.1: FOUR! Sharma crunches Starc through the covers.',
    commentarySource: 'ai',
    ts: '2026-01-01T10:00:01.000Z',
  },
  {
    matchId: 'demo',
    round: 1,
    seq: 2,
    innings: 1,
    over: 0,
    ball: 2,
    legal: true,
    runs: 1,
    extras: { type: null, runs: 0 },
    wicket: null,
    batter: 'R. Sharma',
    bowler: 'M. Starc',
    commentary: '0.2: Tucked to square leg for a quick single.',
    commentarySource: 'template',
    ts: '2026-01-01T10:00:04.000Z',
  },
  {
    matchId: 'demo',
    round: 1,
    seq: 3,
    innings: 1,
    over: 0,
    ball: 2,
    legal: false,
    runs: 1,
    extras: { type: 'wide', runs: 1 },
    wicket: null,
    batter: 'Y. Jaiswal',
    bowler: 'M. Starc',
    commentary: '0.2: Wide down leg side, 1 extra.',
    commentarySource: 'template',
    ts: '2026-01-01T10:00:07.000Z',
  },
  {
    matchId: 'demo',
    round: 1,
    seq: 4,
    innings: 1,
    over: 0,
    ball: 3,
    legal: true,
    runs: 6,
    extras: { type: null, runs: 0 },
    wicket: null,
    batter: 'Y. Jaiswal',
    bowler: 'M. Starc',
    commentary: '0.3: SIX! Jaiswal flicks Starc high over deep square leg!',
    commentarySource: 'ai',
    ts: '2026-01-01T10:00:10.000Z',
  },
  {
    matchId: 'demo',
    round: 1,
    seq: 5,
    innings: 1,
    over: 0,
    ball: 4,
    legal: true,
    runs: 0,
    extras: { type: null, runs: 0 },
    wicket: { kind: 'bowled', playerOut: 'Y. Jaiswal' },
    batter: 'Y. Jaiswal',
    bowler: 'M. Starc',
    commentary: '0.4: OUT! Starc cleans up Jaiswal with a sharp yorker.',
    commentarySource: 'ai',
    ts: '2026-01-01T10:00:13.000Z',
  },
  {
    matchId: 'demo',
    round: 1,
    seq: 6,
    innings: 1,
    over: 0,
    ball: 5,
    legal: true,
    runs: 2,
    extras: { type: null, runs: 0 },
    wicket: null,
    batter: 'V. Kohli',
    bowler: 'M. Starc',
    ts: '2026-01-01T10:00:16.000Z',
  },
];

export const FIXTURE_SCOREBOARD: Scoreboard = {
  innings: 1,
  runs: 14,
  wickets: 1,
  legalBalls: 5,
  overs: '0.5',
  runRate: 16.8,
  batters: [
    { name: 'R. Sharma', runs: 5, ballsFaced: 2, fours: 1, sixes: 0, strikeRate: 250, out: false },
    { name: 'Y. Jaiswal', runs: 6, ballsFaced: 2, fours: 0, sixes: 1, strikeRate: 300, out: true },
    { name: 'V. Kohli', runs: 2, ballsFaced: 1, fours: 0, sixes: 0, strikeRate: 200, out: false },
  ],
  bowlers: [
    { name: 'M. Starc', legalBalls: 5, overs: '0.5', runsConceded: 14, wickets: 1, economy: 16.8 },
  ],
  currentOver: FIXTURE_BALLS,
  lastBall: FIXTURE_BALLS[FIXTURE_BALLS.length - 1]!,
};

export interface FixturePrediction {
  id: string;
  round: number;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  state: 'open' | 'locked' | 'scored';
  points: number;
  actualRuns?: number;
}

export const FIXTURE_PREDICTIONS: FixturePrediction[] = [
  { id: 'p1', round: 1, innings: 1, over: 0, bucket: '11+', state: 'scored', points: 10, actualRuns: 14 },
  { id: 'p2', round: 1, innings: 1, over: 1, bucket: '6-10', state: 'open', points: 0 },
];

export const FIXTURE_LEADERBOARD = [
  { rank: 1, userId: 'u1', name: 'Aarav', points: 30, predictions: 4, correct: 3 },
  { rank: 2, userId: 'u2', name: 'Priya', points: 23, predictions: 4, correct: 2 },
  { rank: 3, userId: 'u3', name: 'Vikram', points: 13, predictions: 3, correct: 1 },
  { rank: 4, userId: 'u4', name: 'Neha', points: 10, predictions: 2, correct: 1 },
];

export const FIXTURE_CHAT = [
  { id: 'c1', userId: 'u1', name: 'Aarav', text: 'What a start by Sharma and Jaiswal!', ts: '2026-01-01T10:00:05.000Z' },
  { id: 'c2', userId: 'u2', name: 'Priya', text: 'Starc strikes back right away!', ts: '2026-01-01T10:00:14.000Z' },
];
