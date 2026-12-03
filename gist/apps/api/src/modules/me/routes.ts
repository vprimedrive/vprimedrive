import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { claimUsernameSchema, setPinSchema, updateProfileSchema, usernameLookupSchema, verifyPinSchema, type DeviceSession } from '@gist/shared';
import { parse } from '../../lib/validate';
import { toMeUser, toPublicUser } from '../../lib/serialize';
import { notFound } from '../../lib/errors';
import { audit } from '../../lib/audit';
import { PinService } from '../../lib/pin';
import { AuthService } from '../auth/service';
import { UsernameService } from './username';

export async function meRoutes(app: FastifyInstance) {
  const { prisma } = app.ctx;
  const usernames = new UsernameService(app.ctx);
  const pins = new PinService(app.ctx);
  const auth = new AuthService(app.ctx, app);
  const authed = { preHandler: app.authenticate };

  app.get('/v1/usernames/check', { config: { rateLimit: { max: 60, timeWindow: '1 minute' } } }, async (req) => {
    const { username } = parse(z.object({ username: z.string().max(40) }), req.query);
    return usernames.check(username);
  });

  app.get('/v1/users/:username', authed, async (req) => {
    const { username } = parse(z.object({ username: usernameLookupSchema }), req.params);
    const u = await prisma.user.findUnique({ where: { username } });
    if (!u || u.status !== 'ACTIVE') throw notFound(`No one on here is called @${username}.`);
    return { user: toPublicUser(u) };
  });

  app.get('/v1/me', authed, async (req) => {
    const u = await prisma.user.findUniqueOrThrow({ where: { id: req.auth.userId } });
    return { user: toMeUser(u) };
  });

  app.patch('/v1/me', authed, async (req) => {
    const data = parse(updateProfileSchema, req.body);
    const u = await prisma.user.update({ where: { id: req.auth.userId }, data });
    await audit(prisma, { actorType: 'user', actorId: u.id, action: 'profile.updated', targetType: 'user', targetId: u.id, ip: req.ip, meta: { fields: Object.keys(data) } });
    return { user: toMeUser(u) };
  });

  app.put('/v1/me/username', authed, async (req) => {
    const { username } = parse(claimUsernameSchema, req.body);
    const u = await usernames.claim(req.auth.userId, username, req.ip);
    return { user: toMeUser(u) };
  });

  app.put('/v1/me/pin', { ...authed, config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
    const { pin, currentPin } = parse(setPinSchema, req.body);
    await pins.setPin(req.auth.userId, pin, currentPin, req.ip);
    return { ok: true };
  });

  app.post('/v1/me/pin/verify', { ...authed, config: { rateLimit: { max: 10, timeWindow: '10 minutes' } } }, async (req) => {
    const { pin } = parse(verifyPinSchema, req.body);
    await pins.verify(req.auth.userId, pin, req.ip);
    return { ok: true };
  });

  app.get('/v1/me/sessions', authed, async (req) => {
    const rows = await prisma.session.findMany({
      where: { userId: req.auth.userId, revokedAt: null },
      orderBy: { lastSeenAt: 'desc' },
    });
    const sessions: DeviceSession[] = rows.map((s) => ({
      id: s.id,
      deviceName: s.deviceName,
      platform: s.platform,
      ip: s.ip,
      createdAt: s.createdAt.toISOString(),
      lastSeenAt: s.lastSeenAt.toISOString(),
      current: s.id === req.auth.sessionId,
      newDeviceUntil: s.newDeviceUntil && s.newDeviceUntil > app.ctx.now() ? s.newDeviceUntil.toISOString() : null,
    }));
    return { sessions };
  });

  app.delete('/v1/me/sessions/:id', authed, async (req) => {
    const { id } = parse(z.object({ id: z.string().uuid() }), req.params);
    const ok = await auth.revokeSession(req.auth.userId, id, 'remote_logout', req.ip);
    if (!ok) throw notFound('That session is already logged out.');
    return { ok: true };
  });

  app.post('/v1/me/sessions/logout-others', authed, async (req) => {
    const others = await prisma.session.findMany({ where: { userId: req.auth.userId, revokedAt: null, NOT: { id: req.auth.sessionId } } });
    for (const s of others) await auth.revokeSession(req.auth.userId, s.id, 'remote_logout', req.ip);
    return { ok: true, count: others.length };
  });
}
