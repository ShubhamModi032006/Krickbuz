import { z } from 'zod';

const DEV_JWT_SECRET = 'dev-secret-change-in-production-min16';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGO_URI: z.string().optional(),
  MONGODB_URI: z.string().optional(),
  REDIS_URL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  JWT_SECRET: z.string().min(16).default(DEV_JWT_SECRET),
  JWT_EXPIRES_IN: z.string().min(1).default('7d'),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().min(6).optional(),
  CORS_ORIGINS: z
    .string()
    .optional()
    .transform((v) =>
      v
        ? v
            .split(',')
            .map((s) => s.trim())
            .filter(Boolean)
        : []
    ),
  WS_MAX_PER_IP: z.coerce.number().int().positive().default(200),
  GROQ_API_KEY: z.string().optional(),
  GEMINI_API_KEY: z.string().optional(),
  GROQ_MODEL: z.string().default('llama-3.1-8b-instant'),
  GEMINI_MODEL: z.string().default('gemini-2.0-flash'),
  LLM_COMMENTARY_PROVIDER: z.enum(['groq', 'gemini', 'null']).default('groq'),
  LLM_MODERATION_PROVIDER: z.enum(['groq', 'gemini', 'null']).default('groq'),
  LLM_ASK_PROVIDER: z.enum(['groq', 'gemini', 'null']).default('gemini'),
  LLM_TIMEOUT_MS: z.coerce.number().int().positive().default(2000),
  INSTANCE_ID: z.string().default('api-local'),
  SIM_ENABLED: z
    .string()
    .default('true')
    .transform((v) => v !== 'false' && v !== '0'),
  SIM_INTERVAL_MS: z.coerce.number().int().positive().default(3000),
  VAPID_PUBLIC_KEY: z.string().optional(),
  VAPID_PRIVATE_KEY: z.string().optional(),
  VAPID_SUBJECT: z.string().default('mailto:admin@krikbuzz.live'),
});

export type AppConfig = Omit<z.infer<typeof EnvSchema>, 'MONGO_URI' | 'MONGODB_URI'> & {
  MONGO_URI: string;
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }

  const explicitMongoUri =
    parsed.data.MONGO_URI?.trim() || parsed.data.MONGODB_URI?.trim() || undefined;

  if (parsed.data.NODE_ENV === 'production') {
    if (!explicitMongoUri) {
      throw new Error(
        'Invalid environment configuration: MONGO_URI or MONGODB_URI is required in production'
      );
    }
    if (
      !env.JWT_SECRET ||
      parsed.data.JWT_SECRET === DEV_JWT_SECRET ||
      parsed.data.JWT_SECRET.length < 32
    ) {
      throw new Error(
        'Invalid environment configuration: JWT_SECRET must be set and at least 32 characters in production'
      );
    }
  }

  const rest = { ...parsed.data };
  delete rest.MONGODB_URI;
  return {
    ...rest,
    MONGO_URI: explicitMongoUri ?? 'mongodb://localhost:27017/krikbuzz',
  };
}
