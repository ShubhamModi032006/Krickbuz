import { z } from 'zod';

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  MONGO_URI: z.string().min(1).default('mongodb://localhost:27017/krikbuzz'),
  REDIS_URL: z
    .string()
    .optional()
    .transform((v) => (v && v.trim().length > 0 ? v.trim() : undefined)),
  JWT_SECRET: z.string().min(16).default('dev-secret-change-in-production-min16'),
  JWT_EXPIRES_IN: z.string().min(1).default('7d'),
  ADMIN_EMAIL: z.string().email().optional(),
  ADMIN_PASSWORD: z.string().min(6).optional(),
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
});

export type AppConfig = z.infer<typeof EnvSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment configuration: ${issues}`);
  }
  return parsed.data;
}
