import { z } from 'zod';

const kobo = (def: number) => z.coerce.number().int().nonnegative().default(def);

const EnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().default(4000),
  HOST: z.string().default('0.0.0.0'),
  DATABASE_URL: z.string().url(),
  REDIS_URL: z.string().optional().transform((v) => (v ? v : undefined)),
  JWT_ACCESS_SECRET: z.string().min(32),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().positive().default(900),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().positive().default(30),
  OTP_PEPPER: z.string().min(8),
  OTP_TTL_SECONDS: z.coerce.number().int().positive().default(300),
  OTP_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  OTP_PROVIDER: z.enum(['mock']).default('mock'),
  PAYMENT_PROVIDER: z.enum(['mock', 'paystack']).default('mock'),
  KYC_PROVIDER: z.enum(['mock']).default('mock'),
  PAYSTACK_SECRET_KEY: z.string().optional(),
  RATE_LIMIT_ENABLED: z.enum(['true', 'false']).default('true').transform((v) => v === 'true'),
  LIMIT_TIER0_DAILY: kobo(0),
  LIMIT_TIER1_DAILY: kobo(3_000_000),
  LIMIT_TIER2_DAILY: kobo(50_000_000),
  LIMIT_TIER3_DAILY: kobo(500_000_000),
  LIMIT_TIER0_PER_TX: kobo(0),
  LIMIT_TIER1_PER_TX: kobo(3_000_000),
  LIMIT_TIER2_PER_TX: kobo(20_000_000),
  LIMIT_TIER3_PER_TX: kobo(100_000_000),
  NEW_DEVICE_DAILY_CAP: kobo(2_000_000),
  NEW_DEVICE_CAP_HOURS: z.coerce.number().int().nonnegative().default(24),
  PIN_MAX_ATTEMPTS: z.coerce.number().int().positive().default(5),
  PIN_LOCK_MINUTES: z.coerce.number().int().positive().default(60),
  USERNAME_HOLD_DAYS: z.coerce.number().int().nonnegative().default(30),
});

export type Config = z.infer<typeof EnvSchema> & {
  limits: {
    dailyByTier: Record<number, number>;
    perTxByTier: Record<number, number>;
    newDeviceDailyCap: number;
    newDeviceCapHours: number;
  };
};

export function loadConfig(env: NodeJS.ProcessEnv = process.env, overrides: Partial<Record<string, string>> = {}): Config {
  const parsed = EnvSchema.safeParse({ ...env, ...overrides });
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Invalid environment configuration:\n${msg}`);
  }
  const c = parsed.data;
  if (c.NODE_ENV === 'production' && c.OTP_PROVIDER === 'mock')
    throw new Error('Refusing to start in production with the mock OTP provider.');
  return {
    ...c,
    limits: {
      dailyByTier: { 0: c.LIMIT_TIER0_DAILY, 1: c.LIMIT_TIER1_DAILY, 2: c.LIMIT_TIER2_DAILY, 3: c.LIMIT_TIER3_DAILY },
      perTxByTier: { 0: c.LIMIT_TIER0_PER_TX, 1: c.LIMIT_TIER1_PER_TX, 2: c.LIMIT_TIER2_PER_TX, 3: c.LIMIT_TIER3_PER_TX },
      newDeviceDailyCap: c.NEW_DEVICE_DAILY_CAP,
      newDeviceCapHours: c.NEW_DEVICE_CAP_HOURS,
    },
  };
}
