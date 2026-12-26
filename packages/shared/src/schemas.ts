import { z } from 'zod';

export const RoleSchema = z.enum(['fan', 'admin']);
export type Role = z.infer<typeof RoleSchema>;

export const SignupBodySchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(8).max(128),
  name: z.string().trim().min(1).max(80),
});
export type SignupBody = z.infer<typeof SignupBodySchema>;

export const LoginBodySchema = z.object({
  email: z.string().trim().email(),
  password: z.string().min(1).max(128),
});
export type LoginBody = z.infer<typeof LoginBodySchema>;

export const PublicUserSchema = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string(),
  role: RoleSchema,
});
export type PublicUser = z.infer<typeof PublicUserSchema>;

export const AuthResponseSchema = z.object({
  token: z.string(),
  user: PublicUserSchema,
});
export type AuthResponse = z.infer<typeof AuthResponseSchema>;

export const PredictionBucketSchema = z.enum(['0-5', '6-10', '11+']);
export type PredictionBucket = z.infer<typeof PredictionBucketSchema>;

export const CreatePredictionBodySchema = z.object({
  innings: z.number().int().min(1).max(2),
  over: z.number().int().min(0).max(19),
  bucket: PredictionBucketSchema,
});
export type CreatePredictionBody = z.infer<typeof CreatePredictionBodySchema>;

export const ChatBodySchema = z.object({
  text: z.string().trim().min(1).max(280),
});
export type ChatBody = z.infer<typeof ChatBodySchema>;

export const AskBodySchema = z.object({
  question: z.string().trim().min(1).max(300),
});
export type AskBody = z.infer<typeof AskBodySchema>;

export const SimulateBodySchema = z.object({
  balls: z.number().int().min(1).max(60).default(6),
});
export type SimulateBody = z.infer<typeof SimulateBodySchema>;

export const ExtrasTypeSchema = z.enum(['wide', 'noball', 'bye', 'legbye']).nullable();
export type ExtrasType = z.infer<typeof ExtrasTypeSchema>;

export const BallExtrasSchema = z.object({
  type: ExtrasTypeSchema,
  runs: z.number().int().min(0),
});
export type BallExtras = z.infer<typeof BallExtrasSchema>;

export const WicketKindSchema = z.enum(['bowled', 'caught', 'lbw', 'runout', 'stumped']);
export type WicketKind = z.infer<typeof WicketKindSchema>;

export const BallWicketSchema = z
  .object({
    kind: WicketKindSchema,
    playerOut: z.string(),
  })
  .nullable();
export type BallWicket = z.infer<typeof BallWicketSchema>;

export const BallSchema = z.object({
  matchId: z.string(),
  round: z.number().int().min(1).default(1),
  seq: z.number().int().positive(),
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number().int().min(0),
  ball: z.number().int().min(0).max(6),
  legal: z.boolean(),
  runs: z.number().int().min(0),
  extras: BallExtrasSchema,
  wicket: BallWicketSchema,
  batter: z.string(),
  bowler: z.string(),
  commentary: z.string().optional(),
  commentarySource: z.enum(['ai', 'template']).optional(),
  ts: z.string(),
});
export type Ball = z.infer<typeof BallSchema>;

export interface BatterStats {
  name: string;
  runs: number;
  ballsFaced: number;
  fours: number;
  sixes: number;
  strikeRate: number;
  out: boolean;
}

export interface BowlerStats {
  name: string;
  legalBalls: number;
  overs: string;
  runsConceded: number;
  wickets: number;
  economy: number;
}

export interface Scoreboard {
  innings: 1 | 2;
  runs: number;
  wickets: number;
  legalBalls: number;
  overs: string;
  runRate: number;
  batters: BatterStats[];
  bowlers: BowlerStats[];
  currentOver: Ball[];
  lastBall: Ball | null;
}

export interface ApiErrorResponse {
  error: string;
  message: string;
  details?: unknown;
}
