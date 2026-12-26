import bcrypt from 'bcrypt';
import { Collection, Db, MongoClient, ObjectId } from 'mongodb';
import type { BallExtras, BallWicket, PredictionBucket, Role } from '@krikbuzz/shared';

export interface UserDoc {
  _id: ObjectId;
  email: string;
  passwordHash: string;
  name: string;
  role: Role;
  createdAt: Date;
}

export interface MatchDoc {
  _id: string;
  teams: [string, string];
  status: 'live' | 'completed' | 'upcoming';
  currentInnings: 1 | 2;
  currentRound: number;
  createdAt: Date;
}

export interface CounterDoc {
  _id: string;
  seq: number;
}

export interface BallDoc {
  _id?: ObjectId;
  matchId: string;
  round: number;
  seq: number;
  innings: 1 | 2;
  over: number;
  ball: number;
  legal: boolean;
  runs: number;
  extras: BallExtras;
  wicket: BallWicket;
  batter: string;
  bowler: string;
  commentary?: string;
  commentarySource?: 'ai' | 'template';
  ts: string;
}

export interface PredictionDoc {
  _id?: ObjectId;
  matchId: string;
  round: number;
  userId: string;
  innings: 1 | 2;
  over: number;
  bucket: PredictionBucket;
  lockedAt: Date | null;
  scored: boolean;
  points: number;
  actualRuns?: number;
  actualBucket?: PredictionBucket;
  scoredAt?: Date;
  createdAt: Date;
}

export interface ChatDoc {
  _id?: ObjectId;
  matchId: string;
  userId: string;
  name: string;
  text: string;
  ts: Date;
}

export interface ModerationLogDoc {
  _id?: ObjectId;
  userId: string;
  matchId: string;
  category: string;
  textHash: string;
  createdAt: Date;
}

export interface SummaryDoc {
  _id?: ObjectId;
  matchId: string;
  round: number;
  innings: 1 | 2;
  headline: string;
  highlights: [string, string, string];
  source: 'ai' | 'template';
  createdAt: Date;
}

export interface PushSubscriptionDoc {
  _id?: ObjectId;
  matchId: string;
  endpoint: string;
  keys: {
    p256dh: string;
    auth: string;
  };
  userId?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface MongoContext {
  client: MongoClient;
  db: Db;
  users: Collection<UserDoc>;
  matches: Collection<MatchDoc>;
  counters: Collection<CounterDoc>;
  balls: Collection<BallDoc>;
  predictions: Collection<PredictionDoc>;
  chat: Collection<ChatDoc>;
  moderationLog: Collection<ModerationLogDoc>;
  summaries: Collection<SummaryDoc>;
  pushSubscriptions: Collection<PushSubscriptionDoc>;
}

export async function connectMongo(uri: string): Promise<MongoContext> {
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db();

  const ctx: MongoContext = {
    client,
    db,
    users: db.collection<UserDoc>('users'),
    matches: db.collection<MatchDoc>('matches'),
    counters: db.collection<CounterDoc>('counters'),
    balls: db.collection<BallDoc>('balls'),
    predictions: db.collection<PredictionDoc>('predictions'),
    chat: db.collection<ChatDoc>('chat'),
    moderationLog: db.collection<ModerationLogDoc>('moderation_log'),
    summaries: db.collection<SummaryDoc>('summaries'),
    pushSubscriptions: db.collection<PushSubscriptionDoc>('push_subscriptions'),
  };

  await ensureIndexes(ctx);
  return ctx;
}

export async function ensureIndexes(ctx: MongoContext): Promise<void> {
  await Promise.all([
    ctx.users.createIndex({ email: 1 }, { unique: true }),
    ctx.balls.createIndex({ matchId: 1, seq: 1 }, { unique: true }),
    ctx.balls.createIndex({ matchId: 1, round: 1, innings: 1, over: 1 }),
    ctx.predictions.createIndex(
      { matchId: 1, round: 1, userId: 1, innings: 1, over: 1 },
      { unique: true }
    ),
    ctx.predictions.createIndex({ matchId: 1, round: 1, innings: 1, over: 1, scored: 1 }),
    ctx.predictions.createIndex({ matchId: 1, scored: 1, userId: 1 }),
    ctx.chat.createIndex({ matchId: 1, ts: 1 }),
    ctx.moderationLog.createIndex({ matchId: 1, createdAt: -1 }),
    ctx.summaries.createIndex({ matchId: 1, round: 1, innings: 1 }, { unique: true }),
    ctx.pushSubscriptions.createIndex({ endpoint: 1 }, { unique: true }),
    ctx.pushSubscriptions.createIndex({ matchId: 1 }),
  ]);
}

export async function seedAdminUser(
  ctx: MongoContext,
  adminEmail?: string,
  adminPassword?: string
): Promise<void> {
  if (!adminEmail || !adminPassword) {
    return;
  }
  const normalizedEmail = adminEmail.trim().toLowerCase();
  const existing = await ctx.users.findOne({ email: normalizedEmail });
  if (existing) {
    return;
  }
  const passwordHash = await bcrypt.hash(adminPassword, 10);
  await ctx.users.updateOne(
    { email: normalizedEmail },
    {
      $setOnInsert: {
        _id: new ObjectId(),
        email: normalizedEmail,
        passwordHash,
        name: 'Match Admin',
        role: 'admin',
        createdAt: new Date(),
      },
    },
    { upsert: true }
  );
}
