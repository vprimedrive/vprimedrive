import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import jwt from '@fastify/jwt';
import rateLimit from '@fastify/rate-limit';
import { APP_NAME } from '@gist/shared';
import { loadConfig, type Config } from './config';
import type { AppContext } from './context';
import { getPrisma } from './lib/prisma';
import { createRedis } from './lib/redis';
import { registerErrorHandler, unauthorized, forbidden } from './lib/errors';
import { createOtpProvider } from './providers/otp';
import { authRoutes } from './modules/auth/routes';
import { meRoutes } from './modules/me/routes';

export interface BuildOptions {
  config?: Config;
  now?: () => Date;
  logger?: boolean;
}

export async function buildApp(opts: BuildOptions = {}): Promise<FastifyInstance> {
  const config = opts.config ?? loadConfig();
  const app = Fastify({
    logger: opts.logger ?? (config.NODE_ENV !== 'test' ? { level: 'info' } : false),
    trustProxy: true,
    bodyLimit: 1_000_000,
  });

  const redis = createRedis(config.REDIS_URL);
  const ctx: AppContext = {
    config,
    prisma: getPrisma(config.DATABASE_URL),
    redis,
    otp: createOtpProvider(config, (m) => app.log.info(m)),
    now: opts.now ?? (() => new Date()),
  };
  app.decorate('ctx', ctx);
  app.decorateRequest('auth', null as never);

  registerErrorHandler(app);
  await app.register(cors, { origin: true, methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE'] });
  await app.register(jwt, { secret: config.JWT_ACCESS_SECRET });
  await app.register(rateLimit, {
    global: true,
    max: 300,
    timeWindow: '1 minute',
    ...(redis ? { redis } : {}),
    enableDraftSpec: true,
    allowList: () => !config.RATE_LIMIT_ENABLED,
  });

  /** Verifies the access token AND that its device session has not been logged out. */
  app.decorate('authenticate', async (req) => {
    let payload: { sub: string; sid: string };
    try {
      payload = await req.jwtVerify();
    } catch {
      throw unauthorized('Your session has expired. Please log in again.', 'token_invalid');
    }
    const session = await ctx.prisma.session.findUnique({ where: { id: payload.sid }, include: { user: { select: { status: true } } } });
    if (!session || session.revokedAt || session.userId !== payload.sub)
      throw unauthorized('This device was logged out. Please log in again.', 'session_revoked');
    if (session.user.status === 'FROZEN' && !req.url.startsWith('/v1/me'))
      throw forbidden('account_frozen', 'Your account is frozen. Please contact support.');
    req.auth = { userId: payload.sub, sessionId: payload.sid };
    const now = ctx.now();
    if (now.getTime() - session.lastSeenAt.getTime() > 60_000)
      await ctx.prisma.session.update({ where: { id: session.id }, data: { lastSeenAt: now } });
  });

  app.get('/health', async () => ({ ok: true, app: APP_NAME }));
  app.get('/v1/config', async () => ({
    appName: APP_NAME,
    paymentProvider: config.PAYMENT_PROVIDER,
    testMode: true,
    limits: config.limits,
  }));

  await app.register(authRoutes);
  await app.register(meRoutes);

  app.addHook('onClose', async () => {
    await redis?.quit().catch(() => {});
  });
  return app;
}
