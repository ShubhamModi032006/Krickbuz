import { z } from 'zod';
import { scoreboard, type Ball } from '@krikbuzz/shared';
import type { MatchDoc } from '../db/mongo.js';
import { TEAM_LINEUPS } from '../engine/simulator.js';
import type { LlmToolDefinition } from './llm.js';

export const TOOL_DEFINITIONS: LlmToolDefinition[] = [
  {
    name: 'currentScore',
    description: 'Get the current match score, wickets, overs, and run rate.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'topScorer',
    description: 'Get the batter with the highest runs in the current innings.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'topWicketTaker',
    description: 'Get the bowler with the most wickets in the current innings.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'batterStats',
    description: 'Get batting stats (runs, balls, fours, sixes, strike rate, out) for a batter.',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
  },
  {
    name: 'bowlerFigures',
    description: 'Get bowling figures (overs, runs conceded, wickets, economy) for a bowler.',
    parameters: {
      type: 'object',
      properties: { name: { type: 'string' } },
      required: ['name'],
    },
  },
  {
    name: 'runsInOver',
    description: 'Get total runs and wickets in a specific innings and 0-indexed over.',
    parameters: {
      type: 'object',
      properties: {
        innings: { type: 'integer', minimum: 1, maximum: 2 },
        over: { type: 'integer', minimum: 0, maximum: 19 },
      },
      required: ['innings', 'over'],
    },
  },
  {
    name: 'lastBalls',
    description: 'Get the last N deliveries (1 to 12) in the match.',
    parameters: {
      type: 'object',
      properties: { n: { type: 'integer', minimum: 1, maximum: 12 } },
      required: ['n'],
    },
  },
  {
    name: 'runRate',
    description: 'Get the current run rate of the innings.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'fallOfWickets',
    description: 'Get the list of wickets fallen in the current innings.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'boundaryCount',
    description: 'Get total fours and sixes hit in the current innings.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'extrasConceded',
    description: 'Get breakdown of extras (wides, no-balls, byes, leg-byes) in the current innings.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
  {
    name: 'matchStatus',
    description: 'Get teams, match status, current round, and current innings.',
    parameters: { type: 'object', properties: {}, required: [] },
  },
];

const NameArgsSchema = z.object({ name: z.string().trim().min(1).max(60) });
const RunsInOverArgsSchema = z.object({
  innings: z.coerce.number().int().min(1).max(2),
  over: z.coerce.number().int().min(0).max(19),
});
const LastBallsArgsSchema = z.object({
  n: z.coerce.number().int().min(1).max(12).default(6),
});

function editDistance(a: string, b: string): number {
  const dp: number[][] = Array.from({ length: a.length + 1 }, (_, i) =>
    Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0))
  );
  for (let i = 1; i <= a.length; i++) {
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i]![j] = Math.min(
        dp[i - 1]![j]! + 1,
        dp[i]![j - 1]! + 1,
        dp[i - 1]![j - 1]! + cost
      );
    }
  }
  return dp[a.length]![b.length]!;
}

export function matchPlayerName<T extends { name: string }>(
  query: string,
  candidates: readonly T[]
): T | undefined {
  const q = query.trim().toLowerCase();
  if (!q) return undefined;

  // 1. Exact or substring match
  const exact = candidates.find((c) => c.name.toLowerCase() === q);
  if (exact) return exact;

  const substr = candidates.find((c) => c.name.toLowerCase().includes(q));
  if (substr) return substr;

  // 2. Fuzzy match on last name token (handles misspellings like "Kholi" -> "Kohli", "Bumra" -> "Bumrah")
  let best: { item: T; dist: number } | undefined;
  for (const c of candidates) {
    const parts = c.name.toLowerCase().split(/[\s.]+/).filter((p) => p.length >= 3);
    for (const part of parts) {
      const d = editDistance(q, part);
      const maxAllowed = part.length <= 4 ? 1 : 2;
      if (d <= maxAllowed && (!best || d < best.dist)) {
        best = { item: c, dist: d };
      }
    }
  }
  return best?.item;
}

export interface ToolExecutionResult {
  tool: string;
  args: Record<string, unknown>;
  hasData: boolean;
  refuseReason?: string;
  data: Record<string, unknown>;
  render: () => string;
}

export function executeAskTool(
  tool: string,
  rawArgs: unknown,
  match: MatchDoc,
  balls: readonly Ball[]
): ToolExecutionResult | null {
  const round = match.currentRound ?? 1;
  const innings = match.currentInnings ?? 1;
  const sb = scoreboard(balls, innings, round);

  if (tool === 'matchStatus') {
    const data = {
      scope: { round, innings },
      teams: match.teams,
      status: match.status,
      currentInnings: innings,
      currentRound: round,
    };
    return {
      tool,
      args: {},
      hasData: true,
      data,
      render: () =>
        `${match.teams[0]} vs ${match.teams[1]} is ${match.status} (Round ${round}, Innings ${innings}).`,
    };
  }

  if (balls.length === 0) {
    return {
      tool,
      args: {},
      hasData: false,
      refuseReason: 'No deliveries have been bowled yet in this match, so that data is not available yet.',
      data: { scope: { round, innings } },
      render: () => 'No deliveries have been bowled yet in this match.',
    };
  }

  switch (tool) {
    case 'currentScore': {
      const data = {
        scope: { round, innings },
        teams: match.teams,
        runs: sb.runs,
        wickets: sb.wickets,
        overs: sb.overs,
        runRate: sb.runRate,
      };
      return {
        tool,
        args: {},
        hasData: true,
        data,
        render: () =>
          `Score is ${sb.runs}/${sb.wickets} in ${sb.overs} overs (run rate ${sb.runRate}) in innings ${innings}.`,
      };
    }

    case 'runRate': {
      const data = {
        scope: { round, innings },
        runRate: sb.runRate,
        runs: sb.runs,
        overs: sb.overs,
      };
      return {
        tool,
        args: {},
        hasData: true,
        data,
        render: () =>
          `The current run rate is ${sb.runRate} (${sb.runs} runs in ${sb.overs} overs).`,
      };
    }

    case 'topScorer': {
      const sorted = [...sb.batters].sort((a, b) => b.runs - a.runs || a.ballsFaced - b.ballsFaced);
      const top = sorted[0];
      if (!top) {
        return {
          tool,
          args: {},
          hasData: false,
          refuseReason: 'No batting data is available yet.',
          data: { scope: { round, innings } },
          render: () => 'No batting data is available yet.',
        };
      }
      const data = {
        scope: { round, innings },
        name: top.name,
        runs: top.runs,
        ballsFaced: top.ballsFaced,
        fours: top.fours,
        sixes: top.sixes,
        strikeRate: top.strikeRate,
      };
      return {
        tool,
        args: {},
        hasData: true,
        data,
        render: () =>
          `${top.name} is the top scorer with ${top.runs} runs off ${top.ballsFaced} balls (SR ${top.strikeRate}).`,
      };
    }

    case 'topWicketTaker': {
      const sorted = [...sb.bowlers].sort(
        (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
      );
      const top = sorted[0];
      if (!top) {
        return {
          tool,
          args: {},
          hasData: false,
          refuseReason: 'No bowling data is available yet.',
          data: { scope: { round, innings } },
          render: () => 'No bowling data is available yet.',
        };
      }
      const data = {
        scope: { round, innings },
        name: top.name,
        wickets: top.wickets,
        runsConceded: top.runsConceded,
        overs: top.overs,
        economy: top.economy,
      };
      return {
        tool,
        args: {},
        hasData: true,
        data,
        render: () =>
          `${top.name} leads the bowling with ${top.wickets} wickets for ${top.runsConceded} runs in ${top.overs} overs.`,
      };
    }

    case 'batterStats': {
      const parsed = NameArgsSchema.safeParse(rawArgs);
      if (!parsed.success) return null;
      const batter = matchPlayerName(parsed.data.name, sb.batters);
      if (!batter) {
        return {
          tool,
          args: parsed.data,
          hasData: false,
          refuseReason: `I can only answer from this match's recorded data, and ${parsed.data.name} has not batted in this innings.`,
          data: { scope: { round, innings } },
          render: () => `${parsed.data.name} has not batted in this innings.`,
        };
      }
      const data = {
        scope: { round, innings },
        ...batter,
      };
      return {
        tool,
        args: parsed.data,
        hasData: true,
        data,
        render: () =>
          `${batter.name}: ${batter.runs} runs off ${batter.ballsFaced} balls (${batter.fours} fours, ${batter.sixes} sixes, SR ${batter.strikeRate}, ${batter.out ? 'out' : 'not out'}).`,
      };
    }

    case 'bowlerFigures': {
      const parsed = NameArgsSchema.safeParse(rawArgs);
      if (!parsed.success) return null;
      const bowler = matchPlayerName(parsed.data.name, sb.bowlers);
      if (!bowler) {
        return {
          tool,
          args: parsed.data,
          hasData: false,
          refuseReason: `I can only answer from this match's recorded data, and ${parsed.data.name} has not bowled in this innings.`,
          data: { scope: { round, innings } },
          render: () => `${parsed.data.name} has not bowled in this innings.`,
        };
      }
      const data = {
        scope: { round, innings },
        ...bowler,
      };
      return {
        tool,
        args: parsed.data,
        hasData: true,
        data,
        render: () =>
          `${bowler.name}: ${bowler.overs} overs, ${bowler.runsConceded} runs, ${bowler.wickets} wickets (economy ${bowler.economy}).`,
      };
    }

    case 'runsInOver': {
      const parsed = RunsInOverArgsSchema.safeParse(rawArgs);
      if (!parsed.success) return null;
      const overBalls = balls.filter(
        (b) =>
          (b.round ?? 1) === round &&
          b.innings === parsed.data.innings &&
          b.over === parsed.data.over
      );
      if (overBalls.length === 0) {
        return {
          tool,
          args: parsed.data,
          hasData: false,
          refuseReason: `Over ${parsed.data.over} of innings ${parsed.data.innings} has not been bowled yet.`,
          data: { scope: { round, innings: parsed.data.innings } },
          render: () => `Over ${parsed.data.over} of innings ${parsed.data.innings} has not started yet.`,
        };
      }
      const runs = overBalls.reduce((s, b) => s + b.runs, 0);
      const wickets = overBalls.filter((b) => b.wicket !== null).length;
      const data = {
        scope: { round, innings: parsed.data.innings },
        innings: parsed.data.innings,
        over: parsed.data.over,
        runs,
        wickets,
        deliveries: overBalls.length,
      };
      return {
        tool,
        args: parsed.data,
        hasData: true,
        data,
        render: () =>
          `Innings ${parsed.data.innings}, over ${parsed.data.over}: ${runs} runs and ${wickets} wickets from ${overBalls.length} deliveries.`,
      };
    }

    case 'lastBalls': {
      const parsed = LastBallsArgsSchema.safeParse(rawArgs ?? {});
      if (!parsed.success) return null;
      const recent = balls.slice(-parsed.data.n);
      const data = {
        scope: { round, innings },
        count: recent.length,
        balls: recent.map((b) => ({
          overBall: `${b.over}.${b.ball}`,
          runs: b.runs,
          wicket: b.wicket ? b.wicket.kind : null,
          batter: b.batter,
          bowler: b.bowler,
        })),
      };
      const summary = recent
        .map((b) => `${b.over}.${b.ball}: ${b.wicket ? 'W' : b.runs}`)
        .join(', ');
      return {
        tool,
        args: parsed.data,
        hasData: true,
        data,
        render: () => `Last ${recent.length} deliveries: ${summary}.`,
      };
    }

    case 'fallOfWickets': {
      const wicketBalls = balls.filter(
        (b) => (b.round ?? 1) === round && b.innings === innings && b.wicket !== null
      );
      const data = {
        scope: { round, innings },
        wickets: wicketBalls.length,
        falls: wicketBalls.map((b) => ({
          playerOut: b.wicket!.playerOut,
          kind: b.wicket!.kind,
          overBall: `${b.over}.${b.ball}`,
          bowler: b.bowler,
        })),
      };
      if (wicketBalls.length === 0) {
        return {
          tool,
          args: {},
          hasData: true,
          data,
          render: () => `No wickets have fallen in innings ${innings}.`,
        };
      }
      const list = wicketBalls
        .map((b) => `${b.wicket!.playerOut} (${b.over}.${b.ball})`)
        .join(', ');
      return {
        tool,
        args: {},
        hasData: true,
        data,
        render: () => `${wicketBalls.length} wickets in innings ${innings}: ${list}.`,
      };
    }

    case 'boundaryCount': {
      const fours = sb.batters.reduce((s, b) => s + b.fours, 0);
      const sixes = sb.batters.reduce((s, b) => s + b.sixes, 0);
      const total = fours + sixes;
      const data = { scope: { round, innings }, fours, sixes, total };
      return {
        tool,
        args: {},
        hasData: true,
        data,
        render: () => `Innings ${innings} has ${total} boundaries (${fours} fours, ${sixes} sixes).`,
      };
    }

    case 'extrasConceded': {
      const inningsBalls = balls.filter(
        (b) => (b.round ?? 1) === round && b.innings === innings
      );
      let wides = 0;
      let noballs = 0;
      let byes = 0;
      let legbyes = 0;
      for (const b of inningsBalls) {
        if (b.extras.type === 'wide') wides += b.extras.runs;
        else if (b.extras.type === 'noball') noballs += b.extras.runs;
        else if (b.extras.type === 'bye') byes += b.extras.runs;
        else if (b.extras.type === 'legbye') legbyes += b.extras.runs;
      }
      const total = wides + noballs + byes + legbyes;
      const data = { scope: { round, innings }, total, wides, noballs, byes, legbyes };
      return {
        tool,
        args: {},
        hasData: true,
        data,
        render: () =>
          `Extras conceded in innings ${innings}: ${total} (wides ${wides}, no-balls ${noballs}, byes ${byes}, leg-byes ${legbyes}).`,
      };
    }

    default:
      return null;
  }
}

const ALL_KNOWN_PLAYERS = Array.from(
  new Set([
    ...TEAM_LINEUPS[1].batters,
    ...TEAM_LINEUPS[1].bowlers,
    ...TEAM_LINEUPS[2].batters,
    ...TEAM_LINEUPS[2].bowlers,
  ])
);

export function validateGroundedAnswer(
  answer: string,
  toolData: Record<string, unknown>,
  question: string
): boolean {
  const trimmed = answer.trim();
  if (!trimmed) return false;

  const serializedData = JSON.stringify(toolData);
  const dataNumbers = new Set<string>(serializedData.match(/\d+(?:\.\d+)?/g) ?? []);
  const answerNumbers = trimmed.match(/\d+(?:\.\d+)?/g) ?? [];

  for (const num of answerNumbers) {
    if (!dataNumbers.has(num)) {
      return false;
    }
  }

  const lowerData = serializedData.toLowerCase();
  const lowerQuestion = question.toLowerCase();
  const lowerAnswer = trimmed.toLowerCase();

  for (const player of ALL_KNOWN_PLAYERS) {
    const tokens = player.toLowerCase().split(/[\s.]+/).filter((t) => t.length >= 3);
    for (const tok of tokens) {
      if (new RegExp(`\\b${tok}\\b`, 'i').test(lowerAnswer)) {
        if (!lowerData.includes(tok) && !lowerQuestion.includes(tok)) {
          return false;
        }
      }
    }
  }

  return true;
}
