import type { Ball } from '@krikbuzz/shared';
import type { CommentaryQueue } from '../ai/commentary.js';
import type { SummaryService } from '../ai/summary.js';
import type { MongoContext } from '../db/mongo.js';
import { matchBallsChannel, type Bus } from '../realtime/bus.js';
import type { PredictionService } from '../services/predictions.js';
import type { PushService } from '../services/push.js';
import type { LeaderLock } from './leader.js';
import {
  createInitialSimState,
  DEMO_MATCH_ID,
  DEMO_TEAMS,
  deriveSimState,
  mulberry32,
  nextBall,
  type SimState,
} from './simulator.js';

export type BallListener = (ball: Ball) => void;

export interface MatchRunnerOptions {
  intervalMs?: number;
  resetDelayMs?: number;
  seed?: number;
  instanceId?: string;
  bus?: Bus;
  leaderLock?: LeaderLock;
  predictionService?: PredictionService;
  commentaryQueue?: CommentaryQueue;
  summaryService?: SummaryService;
  pushService?: PushService;
  leaderTtlMs?: number;
  leaderRenewMs?: number;
  leaderRetryMs?: number;
  onLeaderChange?: (isLeader: boolean, instanceId: string) => void;
}

const LEADER_LOCK_KEY = 'krik:sim-leader';

export class MatchRunner {
  private readonly mongo: MongoContext;
  private readonly intervalMs: number;
  private readonly resetDelayMs: number;
  private readonly rng: () => number;
  private readonly instanceId: string;
  private readonly bus?: Bus;
  private readonly leaderLock?: LeaderLock;
  private readonly predictionService?: PredictionService;
  private readonly commentaryQueue?: CommentaryQueue;
  private readonly summaryService?: SummaryService;
  private readonly pushService?: PushService;
  private readonly leaderTtlMs: number;
  private readonly leaderRenewMs: number;
  private readonly leaderRetryMs: number;
  private readonly onLeaderChange?: (isLeader: boolean, instanceId: string) => void;

  private readonly listeners = new Set<BallListener>();
  private readonly states = new Map<string, SimState>();
  private readonly queues = new Map<string, Promise<unknown>>();

  private intervalTimer: NodeJS.Timeout | undefined;
  private resetTimer: NodeJS.Timeout | undefined;
  private leaderTimer: NodeJS.Timeout | undefined;
  private running = false;
  private isLeader = false;

  constructor(mongo: MongoContext, options: MatchRunnerOptions = {}) {
    this.mongo = mongo;
    this.intervalMs = options.intervalMs ?? 3000;
    this.resetDelayMs = options.resetDelayMs ?? 10000;
    this.rng = mulberry32(options.seed ?? Date.now());
    this.instanceId = options.instanceId ?? 'api-local';
    this.bus = options.bus;
    this.leaderLock = options.leaderLock;
    this.predictionService = options.predictionService;
    this.commentaryQueue = options.commentaryQueue;
    this.summaryService = options.summaryService;
    this.pushService = options.pushService;
    this.leaderTtlMs = options.leaderTtlMs ?? 10000;
    this.leaderRenewMs = options.leaderRenewMs ?? 3000;
    this.leaderRetryMs = options.leaderRetryMs ?? 5000;
    this.onLeaderChange = options.onLeaderChange;
  }

  getIsLeader(): boolean {
    return this.isLeader;
  }

  onBall(cb: BallListener): () => void {
    this.listeners.add(cb);
    return () => {
      this.listeners.delete(cb);
    };
  }

  async ensureDemoMatch(): Promise<void> {
    await this.mongo.matches.updateOne(
      { _id: DEMO_MATCH_ID },
      {
        $setOnInsert: {
          _id: DEMO_MATCH_ID,
          teams: DEMO_TEAMS,
          status: 'live',
          currentInnings: 1,
          currentRound: 1,
          createdAt: new Date(),
        },
      },
      { upsert: true }
    );
  }

  private setLeaderState(nextLeader: boolean): void {
    if (this.isLeader === nextLeader) {
      return;
    }
    this.isLeader = nextLeader;
    if (nextLeader) {
      this.states.delete(DEMO_MATCH_ID);
      console.log(`[MatchRunner] Instance ${this.instanceId} acquired simulator leadership`);
    } else {
      console.log(`[MatchRunner] Instance ${this.instanceId} lost simulator leadership`);
    }
    this.onLeaderChange?.(nextLeader, this.instanceId);
  }

  async tickLeaderElection(): Promise<boolean> {
    if (!this.leaderLock) {
      this.setLeaderState(true);
      return true;
    }

    if (this.isLeader) {
      const renewed = await this.leaderLock.renew(
        LEADER_LOCK_KEY,
        this.instanceId,
        this.leaderTtlMs
      );
      if (!renewed) {
        this.setLeaderState(false);
      }
      return this.isLeader;
    }

    const acquired = await this.leaderLock.tryAcquire(
      LEADER_LOCK_KEY,
      this.instanceId,
      this.leaderTtlMs
    );
    if (acquired) {
      this.setLeaderState(true);
    }
    return this.isLeader;
  }

  private scheduleLeaderLoop(): void {
    if (!this.running || !this.leaderLock) {
      return;
    }
    const delay = this.isLeader ? this.leaderRenewMs : this.leaderRetryMs;
    this.leaderTimer = setTimeout(() => {
      void this.tickLeaderElection()
        .catch((err) => {
          console.error('[MatchRunner] Leader election error:', err);
          this.setLeaderState(false);
        })
        .finally(() => {
          this.scheduleLeaderLoop();
        });
    }, delay);
  }

  async start(): Promise<void> {
    if (this.running) {
      return;
    }
    this.running = true;
    await this.ensureDemoMatch();

    if (this.predictionService) {
      await this.predictionService.catchUpScoring(DEMO_MATCH_ID);
    }

    if (this.leaderLock) {
      await this.tickLeaderElection();
      this.scheduleLeaderLoop();
    } else {
      this.setLeaderState(true);
    }

    if (this.isLeader) {
      await this.loadStateFromDb(DEMO_MATCH_ID);
    }

    this.intervalTimer = setInterval(() => {
      if (!this.isLeader) {
        return;
      }
      void this.emitBalls(DEMO_MATCH_ID, 1).catch((err) => {
        console.error('MatchRunner tick failed:', err);
      });
    }, this.intervalMs);
  }

  async stop(): Promise<void> {
    this.running = false;
    if (this.intervalTimer) {
      clearInterval(this.intervalTimer);
      this.intervalTimer = undefined;
    }
    if (this.resetTimer) {
      clearTimeout(this.resetTimer);
      this.resetTimer = undefined;
    }
    if (this.leaderTimer) {
      clearTimeout(this.leaderTimer);
      this.leaderTimer = undefined;
    }
    this.predictionService?.stopTimers();
    await Promise.allSettled(Array.from(this.queues.values()));
    if (this.leaderLock && this.isLeader) {
      await this.leaderLock.release(LEADER_LOCK_KEY, this.instanceId).catch(() => undefined);
    }
    this.setLeaderState(false);
  }

  private async loadStateFromDb(matchId: string): Promise<SimState> {
    const existing = this.states.get(matchId);
    if (existing) {
      return existing;
    }
    const matchDoc = await this.mongo.matches.findOne({ _id: matchId });
    const fallbackRound = matchDoc?.currentRound ?? 1;
    const storedBalls = await this.mongo.balls
      .find({ matchId }, { projection: { _id: 0 } })
      .sort({ seq: 1 })
      .toArray();
    const derived = deriveSimState(storedBalls as Ball[], matchId, fallbackRound);
    this.states.set(matchId, derived);
    return derived;
  }

  private enqueue<T>(matchId: string, fn: () => Promise<T>): Promise<T> {
    const prev = this.queues.get(matchId) ?? Promise.resolve();
    const next = prev.then(fn, fn);
    this.queues.set(
      matchId,
      next.catch(() => undefined)
    );
    return next;
  }

  async emitBalls(matchId: string, count: number): Promise<Ball[]> {
    return this.enqueue(matchId, async () => {
      if (matchId === DEMO_MATCH_ID) {
        await this.ensureDemoMatch();
      }

      let state = await this.loadStateFromDb(matchId);
      const emitted: Ball[] = [];

      for (let i = 0; i < count; i++) {
        if (state.matchEnded) {
          if (this.running) {
            this.scheduleReset(matchId);
            break;
          }
          const nextRound = await this.resetMatch(matchId);
          state = createInitialSimState(matchId, nextRound);
          this.states.set(matchId, state);
        }

        const prevState = state;
        const { ball: rawBall, nextState } = nextBall(state, this.rng);
        const counterDoc = await this.mongo.counters.findOneAndUpdate(
          { _id: matchId },
          { $inc: { seq: 1 } },
          { upsert: true, returnDocument: 'after' }
        );

        const seq = counterDoc?.seq ?? 1;
        const ball: Ball = {
          ...rawBall,
          seq,
          ts: new Date().toISOString(),
        };

        await this.mongo.balls.insertOne({ ...ball });
        state = nextState;
        this.states.set(matchId, state);

        await this.mongo.matches.updateOne(
          { _id: matchId },
          {
            $set: {
              currentInnings: state.innings,
              status: state.matchEnded ? 'completed' : 'live',
            },
          }
        );

        emitted.push(ball);
        if (this.bus) {
          await this.bus.publish(matchBallsChannel(matchId), JSON.stringify(ball));
        }
        for (const listener of this.listeners) {
          listener(ball);
        }

        // Non-blocking commentary & wicket push notifications AFTER ball is stored and published
        this.commentaryQueue?.enqueue(ball);
        if (ball.wicket && this.pushService) {
          void this.pushService.notifyWicket(ball).catch(() => undefined);
        }

        if (this.predictionService) {
          await this.predictionService.lockOverIfNeeded(
            matchId,
            ball.round,
            ball.innings,
            ball.over,
            ball.ts
          );

          const inningsChanged = nextState.innings !== prevState.innings;
          const matchEndedNow = nextState.matchEnded;
          const overCompleted = (ball.legal && ball.ball === 6) || inningsChanged || matchEndedNow;

          if (overCompleted) {
            const scoredCount = await this.predictionService.scoreOver(
              matchId,
              ball.round,
              ball.innings,
              ball.over
            );
            if (scoredCount > 0 && this.bus) {
              await this.predictionService.publishLeaderboardThrottled(matchId, this.bus);
            }
          }
        }

        if ((nextState.innings !== prevState.innings || nextState.matchEnded) && this.summaryService) {
          void this.summaryService
            .generateAndPublish(matchId, ball.round, ball.innings)
            .catch((err) => {
              console.error('[MatchRunner] Summary generation failed:', err);
            });
        }

        if (state.matchEnded && this.running) {
          this.scheduleReset(matchId);
          break;
        }
      }

      return emitted;
    });
  }

  private scheduleReset(matchId: string): void {
    if (this.resetTimer) {
      return;
    }
    this.resetTimer = setTimeout(() => {
      this.resetTimer = undefined;
      void this.enqueue(matchId, async () => {
        await this.resetMatch(matchId);
      }).catch((err) => {
        console.error('MatchRunner reset failed:', err);
      });
    }, this.resetDelayMs);
  }

  private async resetMatch(matchId: string): Promise<number> {
    await this.mongo.balls.deleteMany({ matchId });
    const updated = await this.mongo.matches.findOneAndUpdate(
      { _id: matchId },
      {
        $set: { status: 'live', currentInnings: 1 },
        $inc: { currentRound: 1 },
      },
      { returnDocument: 'after' }
    );
    const nextRound = updated?.currentRound ?? 2;
    this.states.set(matchId, createInitialSimState(matchId, nextRound));
    return nextRound;
  }

  clearCachedState(matchId?: string): void {
    if (matchId) {
      this.states.delete(matchId);
    } else {
      this.states.clear();
    }
  }
}
