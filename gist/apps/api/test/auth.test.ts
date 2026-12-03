import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { bearer, makeApp, nextPhone, resetDb, signUp, testClock } from './helpers';
import { getPrisma } from '../src/lib/prisma';

let app: FastifyInstance;
let clock: ReturnType<typeof testClock>;
const prisma = getPrisma();
const device = (id = 'device-aaaaaaaa') => ({ deviceId: id, deviceName: 'Tecno Spark', platform: 'android' });

beforeEach(async () => {
  await resetDb();
  clock = testClock();
  app?.close();
  app = await makeApp({ clock });
});
afterAll(async () => { await app.close(); await prisma.$disconnect(); });

describe('OTP signup and login', () => {
  it('signs up a new user with the mock OTP and returns tokens', async () => {
    const phone = '08031234567';
    const r1 = await request(app.server).post('/v1/auth/otp/request').send({ phone }).expect(200);
    expect(r1.body.sent).toBe(true);
    const r2 = await request(app.server).post('/v1/auth/otp/verify').send({ phone, code: '123456', device: device() }).expect(200);
    expect(r2.body.isNewUser).toBe(true);
    expect(r2.body.needsUsername).toBe(true);
    expect(r2.body.needsPin).toBe(true);
    expect(r2.body.user.phone).toBe('+2348031234567');
    const me = await request(app.server).get('/v1/me').set('authorization', `Bearer ${r2.body.tokens.accessToken}`).expect(200);
    expect(me.body.user.id).toBe(r2.body.user.id);
  });

  it('rejects a wrong code, and a code reused after success', async () => {
    const phone = nextPhone();
    await request(app.server).post('/v1/auth/otp/request').send({ phone }).expect(200);
    const bad = await request(app.server).post('/v1/auth/otp/verify').send({ phone, code: '000000', device: device() }).expect(400);
    expect(bad.body.error.code).toBe('otp_incorrect');
    await request(app.server).post('/v1/auth/otp/verify').send({ phone, code: '123456', device: device() }).expect(200);
    const again = await request(app.server).post('/v1/auth/otp/verify').send({ phone, code: '123456', device: device() }).expect(400);
    expect(again.body.error.code).toBe('otp_expired');
  });

  it('expires codes and limits attempts', async () => {
    const phone = nextPhone();
    await request(app.server).post('/v1/auth/otp/request').send({ phone }).expect(200);
    for (let i = 0; i < 5; i++) await request(app.server).post('/v1/auth/otp/verify').send({ phone, code: '000000', device: device() }).expect(400);
    const locked = await request(app.server).post('/v1/auth/otp/verify').send({ phone, code: '123456', device: device() }).expect(400);
    expect(locked.body.error.code).toBe('otp_too_many_attempts');

    await request(app.server).post('/v1/auth/otp/request').send({ phone }).expect(200);
    clock.advance(6 * 60_000);
    const expired = await request(app.server).post('/v1/auth/otp/verify').send({ phone, code: '123456', device: device() }).expect(400);
    expect(expired.body.error.code).toBe('otp_expired');
  });

  it('limits OTP requests per phone per hour', async () => {
    const phone = nextPhone();
    for (let i = 0; i < 5; i++) await request(app.server).post('/v1/auth/otp/request').send({ phone }).expect(200);
    await request(app.server).post('/v1/auth/otp/request').send({ phone }).expect(429);
    clock.advanceHours(1.1);
    await request(app.server).post('/v1/auth/otp/request').send({ phone }).expect(200);
  });

  it('validates the phone number', async () => {
    const r = await request(app.server).post('/v1/auth/otp/request').send({ phone: '12345' }).expect(400);
    expect(r.body.error.message).toMatch(/Nigerian/);
  });

  it('rejects requests without a valid token', async () => {
    await request(app.server).get('/v1/me').expect(401);
    await request(app.server).get('/v1/me').set('authorization', 'Bearer nonsense').expect(401);
  });
});

describe('sessions and refresh tokens', () => {
  it('rotates refresh tokens and revokes the session when an old one is reused', async () => {
    const u = await signUp(app, 'victor');
    const r1 = await request(app.server).post('/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(200);
    const fresh = r1.body.tokens;
    expect(fresh.refreshToken).not.toBe(u.refreshToken);
    await request(app.server).get('/v1/me').set('authorization', `Bearer ${fresh.accessToken}`).expect(200);

    // An attacker replays the old token: the whole session dies.
    const replay = await request(app.server).post('/v1/auth/refresh').send({ refreshToken: u.refreshToken }).expect(401);
    expect(replay.body.error.code).toBe('refresh_reused');
    await request(app.server).get('/v1/me').set('authorization', `Bearer ${fresh.accessToken}`).expect(401);
    await request(app.server).post('/v1/auth/refresh').send({ refreshToken: fresh.refreshToken }).expect(401);
    expect(await prisma.auditLog.count({ where: { action: 'auth.refresh_reuse_detected' } })).toBe(1);
  });

  it('lists device sessions and logs out a device remotely', async () => {
    const u = await signUp(app, 'amaka');
    await request(app.server).post('/v1/auth/otp/request').send({ phone: u.phone });
    const second = await request(app.server).post('/v1/auth/otp/verify').send({ phone: u.phone, code: '123456', device: device('second-phone-123') }).expect(200);
    const list = await request(app.server).get('/v1/me/sessions').set(bearer(u)).expect(200);
    expect(list.body.sessions).toHaveLength(2);
    const other = list.body.sessions.find((s: { current: boolean }) => !s.current);
    expect(other.newDeviceUntil).not.toBeNull(); // the second device is new: 24h cap applies
    await request(app.server).delete(`/v1/me/sessions/${other.id}`).set(bearer(u)).expect(200);
    await request(app.server).get('/v1/me').set('authorization', `Bearer ${second.body.tokens.accessToken}`).expect(401);
    await request(app.server).get('/v1/me').set(bearer(u)).expect(200);
  });

  it('treats the signup device as trusted and a later unseen device as new for 24 hours', async () => {
    const u = await signUp(app, 'tunde');
    const first = await prisma.session.findFirstOrThrow({ where: { userId: u.id } });
    expect(first.newDeviceUntil).toBeNull();
    await request(app.server).post('/v1/auth/otp/request').send({ phone: u.phone });
    await request(app.server).post('/v1/auth/otp/verify').send({ phone: u.phone, code: '123456', device: device('new-device-999') }).expect(200);
    const s = await prisma.session.findFirstOrThrow({ where: { userId: u.id, deviceId: 'new-device-999' } });
    expect(s.newDeviceUntil!.getTime() - clock.now().getTime()).toBe(24 * 3_600_000);
    // Logging in again on the same device later does not restart the clock as "new".
    clock.advanceDays(3);
    await request(app.server).post('/v1/auth/otp/request').send({ phone: u.phone });
    await request(app.server).post('/v1/auth/otp/verify').send({ phone: u.phone, code: '123456', device: device('new-device-999') }).expect(200);
    const latest = await prisma.session.findFirstOrThrow({ where: { userId: u.id, deviceId: 'new-device-999' }, orderBy: { createdAt: 'desc' } });
    expect(latest.newDeviceUntil).toBeNull();
  });

  it('logout revokes the current session', async () => {
    const u = await signUp(app, 'shop_ade');
    await request(app.server).post('/v1/auth/logout').set(bearer(u)).expect(200);
    await request(app.server).get('/v1/me').set(bearer(u)).expect(401);
  });
});

describe('transaction PIN', () => {
  it('locks payments after 5 wrong PINs and keeps the PIN hashed', async () => {
    const u = await signUp(app, 'victor', { pin: '135790' });
    const row = await prisma.user.findUniqueOrThrow({ where: { id: u.id } });
    expect(row.pinHash).toMatch(/^\$argon2id\$/);
    for (let i = 1; i <= 4; i++) {
      const r = await request(app.server).post('/v1/me/pin/verify').set(bearer(u)).send({ pin: '000000' }).expect(403);
      expect(r.body.error.code).toBe('pin_incorrect');
      expect(r.body.error.details.attemptsLeft).toBe(5 - i);
    }
    const fifth = await request(app.server).post('/v1/me/pin/verify').set(bearer(u)).send({ pin: '000000' }).expect(403);
    expect(fifth.body.error.code).toBe('pin_locked');
    // Even the right PIN fails while locked.
    const right = await request(app.server).post('/v1/me/pin/verify').set(bearer(u)).send({ pin: '135790' }).expect(403);
    expect(right.body.error.code).toBe('pin_locked');
    clock.advance(61 * 60_000);
    await request(app.server).post('/v1/me/pin/verify').set(bearer(u)).send({ pin: '135790' }).expect(200);
    expect(await prisma.auditLog.count({ where: { action: 'pin.locked' } })).toBe(1);
  });

  it('needs the current PIN to change it and rejects simple PINs', async () => {
    const u = await signUp(app, 'amaka', { pin: '135790' });
    const r = await request(app.server).put('/v1/me/pin').set(bearer(u)).send({ pin: '975310' }).expect(400);
    expect(r.body.error.code).toBe('current_pin_required');
    await request(app.server).put('/v1/me/pin').set(bearer(u)).send({ pin: '975310', currentPin: '135790' }).expect(200);
    const simple = await request(app.server).put('/v1/me/pin').set(bearer(u)).send({ pin: '111111', currentPin: '975310' }).expect(400);
    expect(simple.body.error.code).toBe('pin_too_simple');
  });
});

describe('profile and privacy', () => {
  it('updates display name, bio and privacy settings', async () => {
    const u = await signUp(app, 'tunde');
    const r = await request(app.server).patch('/v1/me').set(bearer(u))
      .send({ displayName: 'Tunde B.', bio: 'Ibadan boy', whoCanMessage: 'CONTACTS', lastSeenVisibility: 'NOBODY' }).expect(200);
    expect(r.body.user).toMatchObject({ displayName: 'Tunde B.', whoCanMessage: 'CONTACTS', lastSeenVisibility: 'NOBODY', shareLink: 'https://gist.me/@tunde' });
    await request(app.server).patch('/v1/me').set(bearer(u)).send({ whoCanMessage: 'NOBODY' }).expect(400);
  });
});
