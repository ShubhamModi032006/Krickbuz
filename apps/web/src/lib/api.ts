import { z } from 'zod';
import {
  AuthResponseSchema,
  BallSchema,
  PredictionBucketSchema,
  type AskBody,
  type AuthResponse,
  type Ball,
  type CreatePredictionBody,
  type LoginBody,
  type PredictionBucket,
  type SignupBody,
} from '@krikbuzz/shared';
import { clearSession, getToken } from './auth';

export type ApiErrorKind =
  | 'validation'
  | 'unauthorized'
  | 'not_found'
  | 'conflict'
  | 'moderation'
  | 'rate_limit'
  | 'server'
  | 'network';

export class ApiError extends Error {
  constructor(
    public readonly kind: ApiErrorKind,
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly extra?: { retryAfterMs?: number; category?: string }
  ) {
    super(message);
  }
}

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_URL as string | undefined;
  return configured ? configured.replace(/\/+$/, '') : '';
}

const MatchSummarySchema = z.object({
  id: z.string(),
  teams: z.tuple([z.string(), z.string()]),
  status: z.enum(['live', 'completed', 'upcoming']),
  innings: z.union([z.literal(1), z.literal(2)]),
  score: z.object({
    runs: z.number(),
    wickets: z.number(),
    overs: z.string(),
    runRate: z.number(),
  }),
});
export type MatchSummary = z.infer<typeof MatchSummarySchema>;

const MatchesResponseSchema = z.object({
  matches: z.array(MatchSummarySchema),
});

const BallsResponseSchema = z.object({
  balls: z.array(BallSchema),
});

const OpenPredictionSchema = z.object({
  round: z.number(),
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number(),
  open: z.boolean(),
});
export type OpenPredictionInfo = z.infer<typeof OpenPredictionSchema>;

const MyPredictionItemSchema = z.object({
  id: z.string().optional(),
  round: z.number(),
  innings: z.union([z.literal(1), z.literal(2)]),
  over: z.number(),
  bucket: PredictionBucketSchema,
  state: z.enum(['open', 'locked', 'scored']),
  points: z.number(),
  actualRuns: z.number().optional(),
  actualBucket: PredictionBucketSchema.optional(),
  lockedAt: z.string().nullable(),
  scoredAt: z.string().nullable(),
  createdAt: z.string(),
});
export type MyPredictionItem = z.infer<typeof MyPredictionItemSchema>;

const MyPredictionsResponseSchema = z.object({
  round: z.number(),
  predictions: z.array(MyPredictionItemSchema),
});

const CreatePredictionResponseSchema = z.object({
  prediction: z.object({
    id: z.string(),
    matchId: z.string(),
    round: z.number(),
    innings: z.union([z.literal(1), z.literal(2)]),
    over: z.number(),
    bucket: PredictionBucketSchema,
    scored: z.boolean(),
    points: z.number(),
  }),
});

export const LeaderboardEntrySchema = z.object({
  rank: z.number(),
  userId: z.string(),
  name: z.string(),
  points: z.number(),
  predictions: z.number(),
  correct: z.number(),
});
export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;

const LeaderboardResponseSchema = z.object({
  leaderboard: z.array(LeaderboardEntrySchema),
  me: LeaderboardEntrySchema.optional(),
});

export const ChatMessageSchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  text: z.string(),
  ts: z.string(),
});
export type ChatMessage = z.infer<typeof ChatMessageSchema>;

const ChatListResponseSchema = z.object({
  messages: z.array(ChatMessageSchema),
});

const ChatPostResponseSchema = z.object({
  message: ChatMessageSchema,
});

const AskResponseSchema = z.object({
  answer: z.string(),
  refused: z.boolean(),
  grounding: z
    .object({
      tool: z.string(),
      args: z.record(z.unknown()),
    })
    .nullable(),
});
export type AskResponse = z.infer<typeof AskResponseSchema>;

export const InningsSummarySchema = z.object({
  matchId: z.string(),
  round: z.number(),
  innings: z.union([z.literal(1), z.literal(2)]),
  headline: z.string(),
  highlights: z.array(z.string()),
  source: z.enum(['ai', 'template']).optional(),
});
export type InningsSummary = z.infer<typeof InningsSummarySchema>;

const SummariesResponseSchema = z.object({
  summaries: z.array(InningsSummarySchema),
});

async function requestJson<T>(
  path: string,
  schema: z.ZodType<T, z.ZodTypeDef, unknown>,
  init: RequestInit = {}
): Promise<T> {
  const token = getToken();
  const headers = new Headers(init.headers);
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  let res: Response;
  try {
    res = await fetch(`${getApiBaseUrl()}${path}`, { ...init, headers });
  } catch {
    throw new ApiError('network', 0, 'NETWORK_ERROR', 'Unable to reach server. Check your connection.');
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = (await res.json()) as Record<string, unknown>;
  } catch {
    // Non-JSON response
  }

  if (!res.ok) {
    const code = typeof payload.error === 'string' ? payload.error : `HTTP_${res.status}`;
    const msg =
      typeof payload.message === 'string' ? payload.message : `Request failed (${res.status})`;

    if (res.status === 401) {
      if (token) {
        clearSession(true);
      }
      throw new ApiError('unauthorized', 401, code, 'Please log in to continue.');
    }
    if (res.status === 400) {
      throw new ApiError('validation', 400, code, msg);
    }
    if (res.status === 404) {
      throw new ApiError('not_found', 404, code, msg);
    }
    if (res.status === 409) {
      throw new ApiError('conflict', 409, code, msg);
    }
    if (res.status === 422) {
      const category = typeof payload.category === 'string' ? payload.category : 'policy';
      throw new ApiError('moderation', 422, code, 'That message was blocked by moderation.', {
        category,
      });
    }
    if (res.status === 429) {
      const retryAfterMs =
        typeof payload.retryAfterMs === 'number' ? payload.retryAfterMs : 10_000;
      throw new ApiError('rate_limit', 429, code, 'Too many requests. Please wait.', {
        retryAfterMs,
      });
    }
    throw new ApiError('server', res.status, code, msg);
  }

  return schema.parse(payload);
}

export const api = {
  getMatches(): Promise<{ matches: MatchSummary[] }> {
    return requestJson('/api/matches', MatchesResponseSchema);
  },

  getBalls(matchId: string, opts: { since?: number; round?: 'current' } = {}): Promise<{ balls: Ball[] }> {
    const params = new URLSearchParams();
    if (opts.round === 'current') {
      params.set('round', 'current');
    }
    if (opts.since !== undefined) {
      params.set('since', String(opts.since));
    }
    const qs = params.toString();
    return requestJson(`/api/matches/${encodeURIComponent(matchId)}/balls${qs ? `?${qs}` : ''}`, BallsResponseSchema);
  },

  login(body: LoginBody): Promise<AuthResponse> {
    return requestJson('/api/auth/login', AuthResponseSchema, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  signup(body: SignupBody): Promise<AuthResponse> {
    return requestJson('/api/auth/signup', AuthResponseSchema, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getOpenPrediction(matchId: string): Promise<OpenPredictionInfo> {
    return requestJson(`/api/matches/${encodeURIComponent(matchId)}/predictions/open`, OpenPredictionSchema);
  },

  getMyPredictions(matchId: string): Promise<{ round: number; predictions: MyPredictionItem[] }> {
    return requestJson(`/api/matches/${encodeURIComponent(matchId)}/predictions/me`, MyPredictionsResponseSchema);
  },

  createPrediction(matchId: string, body: CreatePredictionBody & { bucket: PredictionBucket }) {
    return requestJson(`/api/matches/${encodeURIComponent(matchId)}/predictions`, CreatePredictionResponseSchema, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getLeaderboard(matchId: string, limit = 50): Promise<{ leaderboard: LeaderboardEntry[]; me?: LeaderboardEntry }> {
    return requestJson(
      `/api/matches/${encodeURIComponent(matchId)}/leaderboard?limit=${limit}`,
      LeaderboardResponseSchema
    );
  },

  getChat(matchId: string, limit = 50): Promise<{ messages: ChatMessage[] }> {
    return requestJson(
      `/api/matches/${encodeURIComponent(matchId)}/chat?limit=${limit}`,
      ChatListResponseSchema
    );
  },

  postChat(matchId: string, text: string): Promise<{ message: ChatMessage }> {
    return requestJson(`/api/matches/${encodeURIComponent(matchId)}/chat`, ChatPostResponseSchema, {
      method: 'POST',
      body: JSON.stringify({ text }),
    });
  },

  askMatch(matchId: string, body: AskBody): Promise<AskResponse> {
    return requestJson(`/api/matches/${encodeURIComponent(matchId)}/ask`, AskResponseSchema, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  },

  getSummaries(matchId: string): Promise<{ summaries: InningsSummary[] }> {
    return requestJson(`/api/matches/${encodeURIComponent(matchId)}/summaries`, SummariesResponseSchema);
  },
};
