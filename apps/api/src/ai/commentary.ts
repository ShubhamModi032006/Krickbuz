import type { Ball } from '@krikbuzz/shared';
import type { MongoContext } from '../db/mongo.js';
import { TEAM_LINEUPS } from '../engine/simulator.js';
import { matchCommentaryChannel, type Bus } from '../realtime/bus.js';
import type { LlmProvider } from './llm.js';

const ALL_KNOWN_PLAYERS = Array.from(
  new Set([
    ...TEAM_LINEUPS[1].batters,
    ...TEAM_LINEUPS[1].bowlers,
    ...TEAM_LINEUPS[2].batters,
    ...TEAM_LINEUPS[2].bowlers,
  ])
);

export function templateCommentary(ball: Ball): string {
  const pos = `${ball.over}.${ball.ball}`;
  if (ball.wicket) {
    return `${pos}: OUT! ${ball.bowler} dismisses ${ball.wicket.playerOut} (${ball.wicket.kind}).`;
  }
  if (ball.extras.type === 'wide') {
    return `${pos}: Wide from ${ball.bowler} to ${ball.batter}, ${ball.runs} run.`;
  }
  if (ball.extras.type === 'noball') {
    return `${pos}: No-ball by ${ball.bowler}, ${ball.runs} runs scored.`;
  }
  if (ball.extras.type === 'bye' || ball.extras.type === 'legbye') {
    return `${pos}: ${ball.extras.type} off ${ball.bowler}, ${ball.runs} runs taken.`;
  }
  if (ball.runs === 6) {
    return `${pos}: SIX! ${ball.batter} launches ${ball.bowler} over the ropes.`;
  }
  if (ball.runs === 4) {
    return `${pos}: FOUR! ${ball.batter} drives ${ball.bowler} to the boundary.`;
  }
  if (ball.runs === 0) {
    return `${pos}: Dot ball, ${ball.bowler} keeps it tight to ${ball.batter}.`;
  }
  return `${pos}: ${ball.batter} works ${ball.bowler} for ${ball.runs} ${ball.runs === 1 ? 'run' : 'runs'}.`;
}

function getPlayerTokens(fullName: string): string[] {
  return fullName
    .toLowerCase()
    .split(/[\s.]+/)
    .filter((t) => t.length >= 3);
}

export function validateCommentaryOutput(text: string, ball: Ball): boolean {
  const trimmed = text.trim();
  if (!trimmed || trimmed.includes('\n') || trimmed.includes('\r')) {
    return false;
  }

  const words = trimmed.split(/\s+/);
  if (words.length > 30) {
    return false;
  }

  // Allowed numbers: ball.runs, ball.over, ball.ball, ball.extras.runs, and "over.ball"
  const allowedNums = new Set<string>([
    String(ball.runs),
    String(ball.over),
    String(ball.ball),
    String(ball.extras.runs),
    `${ball.over}.${ball.ball}`,
  ]);

  const foundNumbers = trimmed.match(/\d+(?:\.\d+)?/g) ?? [];
  for (const n of foundNumbers) {
    if (!allowedNums.has(n)) {
      return false;
    }
  }

  // Allowed player name tokens (from batter and bowler of this ball)
  const allowedTokens = new Set<string>([
    ...getPlayerTokens(ball.batter),
    ...getPlayerTokens(ball.bowler),
  ]);

  const lowered = trimmed.toLowerCase();
  for (const player of ALL_KNOWN_PLAYERS) {
    const tokens = getPlayerTokens(player);
    for (const tok of tokens) {
      if (!allowedTokens.has(tok) && new RegExp(`\\b${tok}\\b`, 'i').test(lowered)) {
        return false;
      }
    }
  }

  return true;
}

export class CommentaryQueue {
  private readonly pending: Ball[] = [];
  private active = 0;
  private readonly concurrency = 3;
  private readonly maxPending = 100;
  private stopped = false;

  constructor(
    private readonly mongo: MongoContext,
    private readonly bus: Bus,
    private readonly provider: LlmProvider,
    private readonly timeoutMs = 2000
  ) {}

  enqueue(ball: Ball): void {
    if (this.stopped) {
      return;
    }

    if (this.pending.length >= this.maxPending) {
      // Evict oldest job and immediately give it template commentary
      const oldest = this.pending.shift();
      if (oldest) {
        void this.saveAndPublish(oldest, templateCommentary(oldest), 'template');
      }
    }

    this.pending.push(ball);
    this.drain();
  }

  private drain(): void {
    while (!this.stopped && this.active < this.concurrency && this.pending.length > 0) {
      const ball = this.pending.shift()!;
      this.active += 1;
      void this.processBall(ball).finally(() => {
        this.active -= 1;
        this.drain();
      });
    }
  }

  private async processBall(ball: Ball): Promise<void> {
    let text = templateCommentary(ball);
    let source: 'ai' | 'template' = 'template';

    try {
      const ballFact = JSON.stringify({
        overBall: `${ball.over}.${ball.ball}`,
        batter: ball.batter,
        bowler: ball.bowler,
        runs: ball.runs,
        extras: ball.extras,
        wicket: ball.wicket,
      });

      const raw = await this.provider.text({
        system: [
          'You are a live cricket commentator.',
          'Write ONE sentence (max 25 words) of commentary from the provided ball JSON ONLY.',
          'Do NOT mention any match score, history, player career stats, or any player not in the JSON.',
          'No newlines.',
        ].join(' '),
        user: ballFact,
        maxTokens: 60,
        temperature: 0.4,
        timeoutMs: this.timeoutMs,
      });

      const singleLine = raw.replace(/\s+/g, ' ').trim();
      if (validateCommentaryOutput(singleLine, ball)) {
        text = singleLine;
        source = 'ai';
      }
    } catch {
      // Fallback to deterministic template
    }

    await this.saveAndPublish(ball, text, source);
  }

  private async saveAndPublish(
    ball: Ball,
    text: string,
    source: 'ai' | 'template'
  ): Promise<void> {
    await this.mongo.balls.updateOne(
      { matchId: ball.matchId, seq: ball.seq },
      { $set: { commentary: text, commentarySource: source } }
    );

    await this.bus.publish(
      matchCommentaryChannel(ball.matchId),
      JSON.stringify({
        type: 'commentary',
        seq: ball.seq,
        text,
        source,
      })
    );
  }

  async stop(): Promise<void> {
    this.stopped = true;
    this.pending.length = 0;
  }
}
