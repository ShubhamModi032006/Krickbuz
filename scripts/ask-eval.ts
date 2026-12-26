import type { Ball } from '@krikbuzz/shared';
import { AskService } from '../apps/api/src/ai/ask.js';
import { createLlmRegistry } from '../apps/api/src/ai/llm.js';
import { loadConfig } from '../apps/api/src/config.js';
import type { MatchDoc } from '../apps/api/src/db/mongo.js';
import { ASK_GOLDEN_SET } from '../apps/api/tests/askGoldenSet.js';

const SAMPLE_MATCH: MatchDoc = {
  _id: 'demo',
  teams: ['India', 'Australia'],
  status: 'live',
  currentInnings: 1,
  currentRound: 1,
  createdAt: new Date(),
};

const SAMPLE_BALLS: Ball[] = [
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
    ts: '2026-01-01T00:00:01.000Z',
  },
  {
    matchId: 'demo',
    round: 1,
    seq: 2,
    innings: 1,
    over: 0,
    ball: 2,
    legal: true,
    runs: 0,
    extras: { type: null, runs: 0 },
    wicket: { kind: 'bowled', playerOut: 'R. Sharma' },
    batter: 'R. Sharma',
    bowler: 'M. Starc',
    ts: '2026-01-01T00:00:02.000Z',
  },
  {
    matchId: 'demo',
    round: 1,
    seq: 3,
    innings: 1,
    over: 0,
    ball: 3,
    legal: true,
    runs: 6,
    extras: { type: null, runs: 0 },
    wicket: null,
    batter: 'V. Kohli',
    bowler: 'M. Starc',
    ts: '2026-01-01T00:00:03.000Z',
  },
  {
    matchId: 'demo',
    round: 1,
    seq: 4,
    innings: 1,
    over: 0,
    ball: 4,
    legal: true,
    runs: 2,
    extras: { type: null, runs: 0 },
    wicket: null,
    batter: 'Y. Jaiswal',
    bowler: 'J. Hazlewood',
    ts: '2026-01-01T00:00:04.000Z',
  },
];

async function main(): Promise<void> {
  const config = loadConfig();
  const llm = createLlmRegistry(config);
  const askService = new AskService(llm.ask, Math.max(config.LLM_TIMEOUT_MS, 6000));

  console.log(`Running Ask-the-Match eval (${ASK_GOLDEN_SET.length} cases) using provider=${llm.ask.name}`);
  let passed = 0;

  for (const tc of ASK_GOLDEN_SET) {
    const res = await askService.ask(tc.question, SAMPLE_MATCH, SAMPLE_BALLS);
    const ok =
      tc.expectedTool === null
        ? res.refused === true
        : res.refused === false && res.grounding?.tool === tc.expectedTool;

    if (ok) passed += 1;
    console.log(
      `[${ok ? 'PASS' : 'FAIL'}] #${tc.id} (${tc.category}) expected=${tc.expectedTool ?? 'REFUSE'} got=${res.refused ? 'REFUSE' : res.grounding?.tool}`
    );
  }

  console.log(`\nSummary: ${passed}/${ASK_GOLDEN_SET.length} passed`);
  if (passed < ASK_GOLDEN_SET.length) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
