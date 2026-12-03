import type { FastifyInstance } from 'fastify';
import { otpRequestSchema, otpVerifySchema, refreshSchema } from '@gist/shared';
import { parse } from '../../lib/validate';
import { toMeUser } from '../../lib/serialize';
import { AuthService } from './service';

export async function authRoutes(app: FastifyInstance) {
  const auth = new AuthService(app.ctx, app);
  const strict = { config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } };

  app.post('/v1/auth/otp/request', strict, async (req) => {
    const { phone } = parse(otpRequestSchema, req.body);
    return auth.requestOtp(phone);
  });

  app.post('/v1/auth/otp/verify', strict, async (req) => {
    const body = parse(otpVerifySchema, req.body);
    const { user, tokens, isNewUser } = await auth.verifyOtp(body.phone, body.code, body.device, req.ip);
    return { tokens, user: toMeUser(user), isNewUser, needsUsername: !user.username, needsPin: !user.pinHash };
  });

  app.post('/v1/auth/refresh', { config: { rateLimit: { max: 30, timeWindow: '1 minute' } } }, async (req) => {
    const { refreshToken } = parse(refreshSchema, req.body);
    return { tokens: await auth.refresh(refreshToken, req.ip) };
  });

  app.post('/v1/auth/logout', { preHandler: app.authenticate }, async (req) => {
    await auth.revokeSession(req.auth.userId, req.auth.sessionId, 'logout', req.ip);
    return { ok: true };
  });
}
