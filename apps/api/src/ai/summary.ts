import { z } from 'zod';
import { scoreboard, type Ball } from '@krikbuzz/shared';
import type { MongoContext, SummaryDoc } from '../db/mongo.js';
import { matchSummaryChannel, type Bus } from '../realtime/bus.js';
import { validateGroundedAnswer } from './askTools.js';
import type { LlmProvider } from './llm.js';

export interface SummaryFact {
  kind: 'top_batter' | 'best_bowler' | 'biggest_over' | 'boundary_tally';
  data: Record<string, unknown>;
  template: string;
}

export interface InningsFactsBundle {
  innings: 1 | 2;
  runs: number;
  wickets: number;
  overs: string;
  headlineTemplate: string;
  facts: [SummaryFact, SummaryFact, SummaryFact];
}

const LlmSummarySchema = z.object({
  headline: z.string().trim().min(5).max(160),
  highlights: z.tuple([
    z.string().trim().min(5).max(200),
    z.string().trim().min(5).max(200),
    z.string().trim().min(5).max(200),
  ]),
});

export function computeSummaryFacts(
  balls: readonly Ball[],
  innings: 1 | 2,
  round: number
): InningsFactsBundle {
  const inningsBalls = balls.filter(
    (b) => (b.round ?? 1) === round && b.innings === innings
  );
  const sb = scoreboard(inningsBalls, innings, round);

  const facts: SummaryFact[] = [];

  // 1. Top batter
  const topBatter = [...sb.batters].sort((a, b) => b.runs - a.runs || a.ballsFaced - b.ballsFaced)[0];
  if (topBatter) {
    facts.push({
      kind: 'top_batter',
      data: { name: topBatter.name, runs: topBatter.runs, ballsFaced: topBatter.ballsFaced },
      template: `${topBatter.name} top-scored with ${topBatter.runs} runs off ${topBatter.ballsFaced} balls.`,
    });
  }

  // 2. Best bowler
  const bestBowler = [...sb.bowlers].sort(
    (a, b) => b.wickets - a.wickets || a.runsConceded - b.runsConceded
  )[0];
  if (bestBowler) {
    facts.push({
      kind: 'best_bowler',
      data: {
        name: bestBowler.name,
        wickets: bestBowler.wickets,
        runsConceded: bestBowler.runsConceded,
        overs: bestBowler.overs,
      },
      template: `${bestBowler.name} led the bowling with ${bestBowler.wickets} wickets for ${bestBowler.runsConceded} runs in ${bestBowler.overs} overs.`,
    });
  }

  // 3. Biggest over
  const overRuns = new Map<number, number>();
  for (const b of inningsBalls) {
    overRuns.set(b.over, (overRuns.get(b.over) ?? 0) + b.runs);
  }
  let bestOver: { over: number; runs: number } | undefined;
  for (const [over, runs] of overRuns.entries()) {
    if (!bestOver || runs > bestOver.runs) {
      bestOver = { over, runs };
    }
  }
  if (bestOver) {
    facts.push({
      kind: 'biggest_over',
      data: { over: bestOver.over, runs: bestOver.runs },
      template: `Over ${bestOver.over} was the biggest over with ${bestOver.runs} runs scored.`,
    });
  }

  // 4. Boundary tally (fallback if fewer than 3 facts)
  if (facts.length < 3) {
    const fours = sb.batters.reduce((s, b) => s + b.fours, 0);
    const sixes = sb.batters.reduce((s, b) => s + b.sixes, 0);
    facts.push({
      kind: 'boundary_tally',
      data: { fours, sixes },
      template: `The innings featured ${fours} fours and ${sixes} sixes.`,
    });
  }

  while (facts.length < 3) {
    facts.push({
      kind: 'boundary_tally',
      data: { runs: sb.runs, wickets: sb.wickets, overs: sb.overs },
      template: `Innings ${innings} closed at ${sb.runs}/${sb.wickets} in ${sb.overs} overs.`,
    });
  }

  return {
    innings,
    runs: sb.runs,
    wickets: sb.wickets,
    overs: sb.overs,
    headlineTemplate: `Innings ${innings} Summary: ${sb.runs}/${sb.wickets} (${sb.overs} overs)`,
    facts: [facts[0]!, facts[1]!, facts[2]!],
  };
}

export class SummaryService {
  constructor(
    private readonly mongo: MongoContext,
    private readonly bus: Bus,
    private readonly provider: LlmProvider,
    private readonly timeoutMs = 2000
  ) {}

  async generateAndPublish(matchId: string, round: number, innings: 1 | 2): Promise<SummaryDoc | null> {
    const existing = await this.mongo.summaries.findOne({ matchId, round, innings });
    if (existing) {
      return existing;
    }

    const balls = (await this.mongo.balls
      .find({ matchId, round, innings }, { projection: { _id: 0 } })
      .sort({ seq: 1 })
      .toArray()) as Ball[];

    if (balls.length === 0) {
      return null;
    }

    const bundle = computeSummaryFacts(balls, innings, round);
    let headline = bundle.headlineTemplate;
    let highlights: [string, string, string] = [
      bundle.facts[0].template,
      bundle.facts[1].template,
      bundle.facts[2].template,
    ];
    let source: 'ai' | 'template' = 'template';

    try {
      const factData = {
        innings: bundle.innings,
        runs: bundle.runs,
        wickets: bundle.wickets,
        overs: bundle.overs,
        facts: bundle.facts.map((f) => f.data),
      };

      const raw = await this.provider.text({
        system: [
          'Turn the 3 provided cricket innings facts into a crisp JSON summary.',
          'Return STRICT JSON ONLY: {"headline": string, "highlights": [string, string, string]}.',
          'Use ONLY numbers and names present in the input JSON. Never invent stats.',
        ].join(' '),
        user: JSON.stringify(factData),
        maxTokens: 220,
        temperature: 0.2,
        timeoutMs: this.timeoutMs,
      });

      const matchJson = raw.match(/\{[\s\S]*\}/);
      if (matchJson) {
        const parsed = LlmSummarySchema.parse(JSON.parse(matchJson[0]));
        const allValid =
          validateGroundedAnswer(parsed.headline, factData, '') &&
          parsed.highlights.every((h, idx) =>
            validateGroundedAnswer(h, bundle.facts[idx]!.data, '')
          );
        if (allValid) {
          headline = parsed.headline;
          highlights = parsed.highlights;
          source = 'ai';
        }
      }
    } catch {
      // Fallback to deterministic templates
    }

    const doc: SummaryDoc = {
      matchId,
      round,
      innings,
      headline,
      highlights,
      source,
      createdAt: new Date(),
    };

    try {
      await this.mongo.summaries.insertOne(doc);
    } catch (err: unknown) {
      if (typeof err === 'object' && err !== null && 'code' in err && err.code === 11000) {
        // Already created concurrently
        return this.mongo.summaries.findOne({ matchId, round, innings });
      }
      throw err;
    }

    await this.bus.publish(
      matchSummaryChannel(matchId),
      JSON.stringify({
        type: 'summary',
        innings,
        headline,
        highlights,
      })
    );

    return doc;
  }
}
