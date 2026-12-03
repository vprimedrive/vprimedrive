import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app';
import { loadConfig } from '../src/config';
import { getPrisma } from '../src/lib/prisma';

/** A clock tests can move forward. */
export function testClock(start = new Date('2026-06-01T09:00:00Z')) {
  let t = start.getTime();
  return {
    now: () => new Date(t),
    advance: (ms: number) => { t += ms; },
    advanceDays: (d: number) => { t += d * 86_400_000; },
    advanceHours: (h: number) => { t += h * 3_600_000; },
  };
}

export async function makeApp(opts: { clock?: ReturnType<typeof testClock>; env?: Record<string, string> } = {}) {
  const config = loadConfig(process.env, opts.env ?? {});
  const app = await buildApp({ config, now: opts.clock?.now });
  await app.ready();
  return app;
}

export async function resetDb() {
  const prisma = getPrisma();
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    select tablename from pg_tables where schemaname = 'public' and tablename <> '_prisma_migrations'`;
  if (tables.length)
    await prisma.$executeRawUnsafe(`truncate ${tables.map((t) => `"${t.tablename}"`).join(', ')} restart identity cascade`);
}

let phoneCounter = 0;
export const nextPhone = () => `+23481${String(10_000_000 + ++phoneCounter * 7919).slice(-8)}`;

export interface TestUser { id: string; username: string; phone: string; token: string; refreshToken: string; deviceId: string }

/** Signs a user up through the real API: OTP → username → PIN. */
export async function signUp(app: FastifyInstance, username: string, opts: { pin?: string; phone?: string; deviceId?: string } = {}): Promise<TestUser> {
  const phone = opts.phone ?? nextPhone();
  const deviceId = opts.deviceId ?? `device-${username}-${Math.random().toString(36).slice(2)}`;
  const s = app.server;
  await request(s).post('/v1/auth/otp/request').send({ phone }).expect(200);
  const v = await request(s).post('/v1/auth/otp/verify')
    .send({ phone, code: '123456', device: { deviceId, deviceName: 'Test phone', platform: 'android' } }).expect(200);
  const token = v.body.tokens.accessToken as string;
  await request(s).put('/v1/me/username').set('authorization', `Bearer ${token}`).send({ username }).expect(200);
  if (opts.pin !== null) await request(s).put('/v1/me/pin').set('authorization', `Bearer ${token}`).send({ pin: opts.pin ?? '246810' }).expect(200);
  return { id: v.body.user.id, username, phone, token, refreshToken: v.body.tokens.refreshToken, deviceId };
}

export const bearer = (u: { token: string }) => ({ authorization: `Bearer ${u.token}` });
