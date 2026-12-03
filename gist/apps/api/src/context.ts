import type { PrismaClient } from '@prisma/client';
import type { Redis } from 'ioredis';
import type { Config } from './config';
import type { OtpProvider } from './providers/otp';

/** Everything a module needs, created once in buildApp and passed around explicitly. */
export interface AppContext {
  config: Config;
  prisma: PrismaClient;
  redis: Redis | null;
  otp: OtpProvider;
  /** Injectable clock so tests can move time (limits, cooldowns, auto-release). */
  now: () => Date;
}
