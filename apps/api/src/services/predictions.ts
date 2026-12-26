import { ObjectId } from 'mongodb';
import {
  bucketOf,
  scorePrediction,
  type CreatePredictionBody,
  type PredictionBucket,
} from '@krikbuzz/shared';
import type { MongoContext } from '../db/mongo.js';
import { matchLeaderboardChannel, type Bus } from '../realtime/bus.js';

export interface LeaderboardEntry {
  rank: number;
  userId: string;
  name: string;
  points: number;
  predictions: number;
  correct: number;
}

export interface LeaderboardResult {
  leaderboard: LeaderboardEntry[];
  me?: LeaderboardEntry;
}

export class PredictionError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly errorCode: string,
    message: string
  ) {
    super(message);
  }
}

interface CachedLeaderboard {
  entries: LeaderboardEntry[];
  expiresAt: number;
}

const LEADERBOARD_CACHE_TTL_MS = 1000;
const LEADERBOARD_THROTTLE_MS = 1000;

export class PredictionService {
  private readonly mongo: MongoContext;
  private readonly cache = new Map<string, CachedLeaderboard>();
  private readonly lastPublishAt = new Map<string, number>();
  private readonly trailingTimers = new Map<string, NodeJS.Timeout>();

  constructor(mongo: MongoContext) {
    this.mongo = mongo;
  }

  invalidateCache(matchId: string): void {
    this.cache.delete(matchId);
  }

  stopTimers(): void {
    for (const t of this.trailingTimers.values()) {
      clearTimeout(t);
    }
    this.trailingTimers.clear();
  }

  async createPrediction(matchId: string, userId: string, body: CreatePredictionBody) {
    const match = await this.mongo.matches.findOne({ _id: matchId });
    if (!match) {
      throw new PredictionError(404, 'NOT_FOUND', `Match '${matchId}' not found`);
    }

    const round = match.currentRound ?? 1;

    const isLocked = await this.isOverLocked(matchId, round, body.innings as 1 | 2, body.over, match);
    if (isLocked) {
      throw new PredictionError(
        409,
        'OVER_LOCKED',
        `Over ${body.over} of innings ${body.innings} is already locked`
      );
    }

    const doc = {
      _id: new ObjectId(),
      matchId,
      round,
      userId,
      innings: body.innings as 1 | 2,
      over: body.over,
      bucket: body.bucket,
      lockedAt: null as Date | null,
      scored: false,
      points: 0,
      createdAt: new Date(),
    };

    try {
      await this.mongo.predictions.insertOne(doc);
    } catch (err: unknown) {
      if (typeof err === 'object' && err !== null && 'code' in err && err.code === 11000) {
        throw new PredictionError(
          409,
          'ALREADY_PREDICTED',
          `You already predicted over ${body.over} of innings ${body.innings}`
        );
      }
      throw err;
    }

    // Race safety: re-check after insert in case the first ball landed concurrently
    const freshMatch = await this.mongo.matches.findOne({ _id: matchId });
    const lockedAfterInsert = await this.isOverLocked(
      matchId,
      round,
      body.innings as 1 | 2,
      body.over,
      freshMatch ?? match
    );
    if (lockedAfterInsert) {
      await this.mongo.predictions.deleteOne({ _id: doc._id });
      throw new PredictionError(
        409,
        'OVER_LOCKED',
        `Over ${body.over} of innings ${body.innings} is already locked`
      );
    }

    return {
      id: doc._id.toHexString(),
      matchId: doc.matchId,
      round: doc.round,
      userId: doc.userId,
      innings: doc.innings,
      over: doc.over,
      bucket: doc.bucket,
      lockedAt: doc.lockedAt,
      scored: doc.scored,
      points: doc.points,
      createdAt: doc.createdAt.toISOString(),
    };
  }

  private async isOverLocked(
    matchId: string,
    round: number,
    innings: 1 | 2,
    over: number,
    match: { status: string; currentInnings: 1 | 2; currentRound?: number }
  ): Promise<boolean> {
    if (match.status === 'completed') {
      return true;
    }
    if ((match.currentRound ?? 1) !== round) {
      return true;
    }
    if (match.currentInnings > innings) {
      return true;
    }
    const existingBall = await this.mongo.balls.findOne(
      { matchId, round, innings, over },
      { projection: { _id: 1 } }
    );
    if (existingBall) {
      return true;
    }
    // Check if the target innings already ended due to 10 wickets
    const wicketsInInnings = await this.mongo.balls.countDocuments({
      matchId,
      round,
      innings,
      wicket: { $ne: null },
    });
    if (wicketsInInnings >= 10) {
      return true;
    }
    return false;
  }

  async getMyPredictions(matchId: string, userId: string) {
    const match = await this.mongo.matches.findOne({ _id: matchId });
    if (!match) {
      throw new PredictionError(404, 'NOT_FOUND', `Match '${matchId}' not found`);
    }

    const round = match.currentRound ?? 1;
    const docs = await this.mongo.predictions
      .find({ matchId, round, userId })
      .sort({ innings: 1, over: 1 })
      .toArray();

    const predictions = await Promise.all(
      docs.map(async (p) => {
        let state: 'open' | 'locked' | 'scored' = 'open';
        if (p.scored) {
          state = 'scored';
        } else if (
          p.lockedAt !== null ||
          (await this.isOverLocked(matchId, round, p.innings, p.over, match))
        ) {
          state = 'locked';
        }
        return {
          id: p._id?.toHexString(),
          round: p.round,
          innings: p.innings,
          over: p.over,
          bucket: p.bucket,
          state,
          points: p.points,
          actualRuns: p.actualRuns,
          actualBucket: p.actualBucket,
          lockedAt: p.lockedAt ? p.lockedAt.toISOString() : null,
          scoredAt: p.scoredAt ? p.scoredAt.toISOString() : null,
          createdAt: p.createdAt.toISOString(),
        };
      })
    );

    return { round, predictions };
  }

  async getOpenOver(matchId: string) {
    const match = await this.mongo.matches.findOne({ _id: matchId });
    if (!match) {
      throw new PredictionError(404, 'NOT_FOUND', `Match '${matchId}' not found`);
    }

    const round = match.currentRound ?? 1;
    if (match.status === 'completed') {
      return { round, innings: 2 as const, over: 19, open: false };
    }

    const latestBalls = await this.mongo.balls
      .find({ matchId, round }, { projection: { _id: 0 } })
      .sort({ seq: -1 })
      .limit(1)
      .toArray();

    const last = latestBalls[0];
    if (!last) {
      return { round, innings: 1 as const, over: 0, open: true };
    }

    const wicketsInInnings = await this.mongo.balls.countDocuments({
      matchId,
      round,
      innings: last.innings,
      wicket: { $ne: null },
    });
    const inningsEnded =
      wicketsInInnings >= 10 || (last.over >= 19 && last.legal && last.ball >= 6);

    if (inningsEnded) {
      if (last.innings === 1) {
        return { round, innings: 2 as const, over: 0, open: true };
      }
      return { round, innings: 2 as const, over: 19, open: false };
    }

    if (last.over + 1 < 20) {
      return { round, innings: last.innings, over: last.over + 1, open: true };
    }

    if (last.innings === 1) {
      return { round, innings: 2 as const, over: 0, open: true };
    }

    return { round, innings: 2 as const, over: 19, open: false };
  }

  async lockOverIfNeeded(
    matchId: string,
    round: number,
    innings: 1 | 2,
    over: number,
    ts: string
  ): Promise<void> {
    await this.mongo.predictions.updateMany(
      { matchId, round, innings, over, lockedAt: null },
      { $set: { lockedAt: new Date(ts) } }
    );
  }

  async scoreOver(
    matchId: string,
    round: number,
    innings: 1 | 2,
    over: number
  ): Promise<number> {
    const overBalls = await this.mongo.balls
      .find({ matchId, round, innings, over }, { projection: { runs: 1, ts: 1 } })
      .sort({ seq: 1 })
      .toArray();

    if (overBalls.length === 0) {
      return 0;
    }

    const actualRuns = overBalls.reduce((sum, b) => sum + b.runs, 0);
    const actualBucket: PredictionBucket = bucketOf(actualRuns);
    const firstBallTs = new Date(overBalls[0]!.ts);

    const unscored = await this.mongo.predictions
      .find({ matchId, round, innings, over, scored: false })
      .toArray();

    if (unscored.length === 0) {
      return 0;
    }

    let modified = 0;
    const now = new Date();
    for (const pred of unscored) {
      const points = scorePrediction(pred.bucket, actualRuns);
      const res = await this.mongo.predictions.updateOne(
        { _id: pred._id, scored: false },
        {
          $set: {
            scored: true,
            points,
            actualRuns,
            actualBucket,
            scoredAt: now,
            lockedAt: pred.lockedAt ?? firstBallTs,
          },
        }
      );
      modified += res.modifiedCount;
    }

    if (modified > 0) {
      this.invalidateCache(matchId);
    }

    return modified;
  }

  async catchUpScoring(matchId: string): Promise<number> {
    const unscored = await this.mongo.predictions
      .find({ matchId, scored: false })
      .toArray();

    if (unscored.length === 0) {
      return 0;
    }

    const groups = new Map<string, { round: number; innings: 1 | 2; over: number }>();
    for (const p of unscored) {
      const key = `${p.round}:${p.innings}:${p.over}`;
      if (!groups.has(key)) {
        groups.set(key, { round: p.round, innings: p.innings, over: p.over });
      }
    }

    const match = await this.mongo.matches.findOne({ _id: matchId });
    const currentRound = match?.currentRound ?? 1;
    const currentInnings = match?.currentInnings ?? 1;

    let totalScored = 0;
    for (const g of groups.values()) {
      const overBalls = await this.mongo.balls
        .find({ matchId, round: g.round, innings: g.innings, over: g.over })
        .toArray();

      if (overBalls.length === 0) {
        continue;
      }

      const hasSixLegal = overBalls.some((b) => b.legal && b.ball >= 6);
      const wicketsInInnings = await this.mongo.balls.countDocuments({
        matchId,
        round: g.round,
        innings: g.innings,
        wicket: { $ne: null },
      });
      const movedPast =
        g.round < currentRound ||
        (g.round === currentRound && g.innings < currentInnings) ||
        match?.status === 'completed';

      if (hasSixLegal || wicketsInInnings >= 10 || movedPast) {
        totalScored += await this.scoreOver(matchId, g.round, g.innings, g.over);
      }
    }

    return totalScored;
  }

  async getLeaderboard(
    matchId: string,
    limit = 50,
    meUserId?: string
  ): Promise<LeaderboardResult> {
    const match = await this.mongo.matches.findOne({ _id: matchId });
    if (!match) {
      throw new PredictionError(404, 'NOT_FOUND', `Match '${matchId}' not found`);
    }

    const full = await this.getFullRankedLeaderboard(matchId);
    const sliced = full.slice(0, limit);

    if (!meUserId) {
      return { leaderboard: sliced };
    }

    const existingMe = full.find((entry) => entry.userId === meUserId);
    if (existingMe) {
      return { leaderboard: sliced, me: existingMe };
    }

    let name = 'Fan';
    if (ObjectId.isValid(meUserId)) {
      const userDoc = await this.mongo.users.findOne(
        { _id: new ObjectId(meUserId) },
        { projection: { name: 1 } }
      );
      if (userDoc?.name) {
        name = userDoc.name;
      }
    }

    return {
      leaderboard: sliced,
      me: {
        rank: full.length + 1,
        userId: meUserId,
        name,
        points: 0,
        predictions: 0,
        correct: 0,
      },
    };
  }

  private async getFullRankedLeaderboard(matchId: string): Promise<LeaderboardEntry[]> {
    const now = Date.now();
    const cached = this.cache.get(matchId);
    if (cached && cached.expiresAt > now) {
      return cached.entries;
    }

    const rows = await this.mongo.predictions
      .aggregate<{
        _id: string;
        points: number;
        predictions: number;
        correct: number;
        earliestAt: Date;
      }>([
        { $match: { matchId, scored: true } },
        {
          $group: {
            _id: '$userId',
            points: { $sum: '$points' },
            predictions: { $sum: 1 },
            correct: { $sum: { $cond: [{ $eq: ['$points', 10] }, 1, 0] } },
            earliestAt: { $min: '$createdAt' },
          },
        },
        { $sort: { points: -1, correct: -1, earliestAt: 1 } },
      ])
      .toArray();

    const objectIds = rows
      .map((r) => r._id)
      .filter((id) => ObjectId.isValid(id))
      .map((id) => new ObjectId(id));

    const users =
      objectIds.length > 0
        ? await this.mongo.users
            .find({ _id: { $in: objectIds } }, { projection: { name: 1 } })
            .toArray()
        : [];

    const nameMap = new Map<string, string>();
    for (const u of users) {
      nameMap.set(u._id.toHexString(), u.name);
    }

    const entries: LeaderboardEntry[] = [];
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const prev = i > 0 ? entries[i - 1]! : undefined;
      const rank =
        prev && prev.points === row.points && prev.correct === row.correct ? prev.rank : i + 1;

      entries.push({
        rank,
        userId: row._id,
        name: nameMap.get(row._id) ?? 'Fan',
        points: row.points,
        predictions: row.predictions,
        correct: row.correct,
      });
    }

    this.cache.set(matchId, {
      entries,
      expiresAt: now + LEADERBOARD_CACHE_TTL_MS,
    });

    return entries;
  }

  async publishLeaderboardThrottled(matchId: string, bus: Bus): Promise<void> {
    const now = Date.now();
    const last = this.lastPublishAt.get(matchId) ?? 0;
    const elapsed = now - last;

    const doPublish = async () => {
      this.lastPublishAt.set(matchId, Date.now());
      const { leaderboard } = await this.getLeaderboard(matchId, 10);
      await bus.publish(
        matchLeaderboardChannel(matchId),
        JSON.stringify({ type: 'leaderboard', top: leaderboard })
      );
    };

    if (elapsed >= LEADERBOARD_THROTTLE_MS) {
      const existingTimer = this.trailingTimers.get(matchId);
      if (existingTimer) {
        clearTimeout(existingTimer);
        this.trailingTimers.delete(matchId);
      }
      await doPublish();
      return;
    }

    if (!this.trailingTimers.has(matchId)) {
      const delay = LEADERBOARD_THROTTLE_MS - elapsed;
      const timer = setTimeout(() => {
        this.trailingTimers.delete(matchId);
        void doPublish().catch((err) => {
          console.error('[PredictionService] Trailing leaderboard publish failed:', err);
        });
      }, delay);
      this.trailingTimers.set(matchId, timer);
    }
  }
}
