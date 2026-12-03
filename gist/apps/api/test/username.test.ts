import { afterAll, beforeEach, describe, expect, it } from 'vitest';
import request from 'supertest';
import type { FastifyInstance } from 'fastify';
import { bearer, makeApp, resetDb, signUp, testClock } from './helpers';
import { getPrisma } from '../src/lib/prisma';

let app: FastifyInstance;
let clock: ReturnType<typeof testClock>;

beforeEach(async () => {
  await resetDb();
  clock = testClock();
  await app?.close();
  app = await makeApp({ clock });
});
afterAll(async () => { await app.close(); await getPrisma().$disconnect(); });

const check = (u: string) => request(app.server).get('/v1/usernames/check').query({ username: u }).expect(200).then((r) => r.body);

describe('username availability and uniqueness', () => {
  it('reports rule problems in the live check', async () => {
    expect(await check('ab')).toMatchObject({ available: false, reason: 'too_short' });
    expect(await check('9lives')).toMatchObject({ available: false, reason: 'must_start_with_letter' });
    expect(await check('admin')).toMatchObject({ available: false, reason: 'reserved' });
    expect(await check('vic.tor')).toMatchObject({ available: false, reason: 'invalid_characters' });
    expect(await check('victor')).toMatchObject({ available: true, username: 'victor' });
  });

  it('is unique and case-insensitive', async () => {
    await signUp(app, 'victor');
    expect(await check('VICTOR')).toMatchObject({ available: false, reason: 'taken' });
    expect(await check('@Victor')).toMatchObject({ available: false, reason: 'taken' });
    const other = await signUp(app, 'amaka');
    const r = await request(app.server).put('/v1/me/username').set(bearer(other)).send({ username: 'ViCtOr' }).expect(409);
    expect(r.body.error.code).toBe('username_taken');
  });

  it('handles two people racing for the same name', async () => {
    const a = await signUp(app, 'aaa_one');
    const b = await signUp(app, 'bbb_two');
    clock.advanceDays(31);
    const results = await Promise.all([a, b].map((u) => request(app.server).put('/v1/me/username').set(bearer(u)).send({ username: 'hotname' })));
    expect(results.map((r) => r.status).sort()).toEqual([200, 409]);
  });

  it('allows one change every 30 days and holds the old name', async () => {
    const u = await signUp(app, 'victor');
    // First change after the initial claim is free.
    await request(app.server).put('/v1/me/username').set(bearer(u)).send({ username: 'victor_o' }).expect(200);
    const blocked = await request(app.server).put('/v1/me/username').set(bearer(u)).send({ username: 'victor_ok' }).expect(409);
    expect(blocked.body.error.code).toBe('username_change_cooldown');
    expect(blocked.body.error.details.availableAt).toBeTruthy();

    // The released name cannot be grabbed by someone else straight away (impersonation guard).
    const other = await signUp(app, 'amaka');
    expect(await check('victor')).toMatchObject({ available: false, reason: 'held' });
    await request(app.server).put('/v1/me/username').set(bearer(other)).send({ username: 'victor' }).expect(409);

    clock.advanceDays(30);
    await request(app.server).put('/v1/me/username').set(bearer(u)).send({ username: 'victor_ok' }).expect(200);
    clock.advanceDays(1);
    expect(await check('victor')).toMatchObject({ available: true });
  });

  it('looks up a public profile by username', async () => {
    const u = await signUp(app, 'victor');
    const r = await request(app.server).get('/v1/users/@VICTOR').set(bearer(u)).expect(200);
    expect(r.body.user.username).toBe('victor');
    expect(r.body.user.phone).toBeUndefined();
    await request(app.server).get('/v1/users/nobody_here').set(bearer(u)).expect(404);
  });
});
