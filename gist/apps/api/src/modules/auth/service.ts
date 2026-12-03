import type { User } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { AuthTokens } from '@gist/shared';
import type { AppContext } from '../../context';
import { AppError, unauthorized } from '../../lib/errors';
import { hmac, randomToken, safeEqualHex, sha256 } from '../../lib/hash';
import { audit } from '../../lib/audit';

const HOUR = 3_600_000;
const OTP_REQUESTS_PER_HOUR = 5;

export class AuthService {
  constructor(private ctx: AppContext, private app: FastifyInstance) {}

  private otpHash(phone: string, code: string) {
    return hmac(this.ctx.config.OTP_PEPPER, `${phone}:${code}`);
  }

  async requestOtp(phone: string) {
    const { prisma, config } = this.ctx;
    const now = this.ctx.now();
    const recent = await prisma.otpCode.count({ where: { phone, createdAt: { gt: new Date(now.getTime() - HOUR) } } });
    if (recent >= OTP_REQUESTS_PER_HOUR)
      throw new AppError(429, 'otp_rate_limited', 'Too many codes requested. Try again in an hour.');
    const { code } = await this.ctx.otp.send(phone);
    await prisma.$transaction([
      prisma.otpCode.updateMany({ where: { phone, consumedAt: null }, data: { consumedAt: now } }),
      prisma.otpCode.create({
        data: { phone, codeHash: this.otpHash(phone, code), createdAt: now, expiresAt: new Date(now.getTime() + config.OTP_TTL_SECONDS * 1000) },
      }),
    ]);
    return { sent: true, expiresIn: config.OTP_TTL_SECONDS, ...(this.ctx.otp.name === 'mock' ? { devHint: 'Mock OTP: use 123456' } : {}) };
  }

  async verifyOtp(phone: string, code: string, device: { deviceId: string; deviceName?: string; platform: string }, ip: string | null) {
    const { prisma, config } = this.ctx;
    const now = this.ctx.now();
    const otp = await prisma.otpCode.findFirst({
      where: { phone, consumedAt: null, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
    });
    if (!otp) throw new AppError(400, 'otp_expired', 'That code has expired. Request a new one.');
    if (otp.attempts >= config.OTP_MAX_ATTEMPTS)
      throw new AppError(400, 'otp_too_many_attempts', 'Too many wrong codes. Request a new one.');
    // Count the attempt first so parallel guesses cannot exceed the limit.
    await prisma.otpCode.update({ where: { id: otp.id }, data: { attempts: { increment: 1 } } });
    if (!safeEqualHex(otp.codeHash, this.otpHash(phone, code)))
      throw new AppError(400, 'otp_incorrect', 'That code is not correct.', {
        attemptsLeft: Math.max(0, config.OTP_MAX_ATTEMPTS - otp.attempts - 1),
      });
    const consumed = await prisma.otpCode.updateMany({ where: { id: otp.id, consumedAt: null }, data: { consumedAt: now } });
    if (consumed.count === 0) throw new AppError(400, 'otp_expired', 'That code has already been used.');

    let user = await prisma.user.findUnique({ where: { phone } });
    const isNewUser = !user;
    if (!user) {
      user = await prisma.user.create({ data: { phone, phoneHash: sha256(phone), createdAt: now } });
      await audit(prisma, { actorType: 'user', actorId: user.id, action: 'user.signup', targetType: 'user', targetId: user.id, ip });
    }
    const tokens = await this.createSession(user, device, ip);
    return { user, tokens, isNewUser };
  }

  async createSession(user: User, device: { deviceId: string; deviceName?: string; platform: string }, ip: string | null) {
    const { prisma, config } = this.ctx;
    const now = this.ctx.now();
    const { session, tokens } = await prisma.$transaction(async (tx) => {
      const deviceCount = await tx.knownDevice.count({ where: { userId: user.id } });
      const known = await tx.knownDevice.findUnique({ where: { userId_deviceId: { userId: user.id, deviceId: device.deviceId } } });
      // The first device a user ever signs up on is trusted; any later unseen device gets the new-device cap.
      const isNewDevice = deviceCount > 0 && !known;
      if (!known) await tx.knownDevice.create({ data: { userId: user.id, deviceId: device.deviceId, firstSeenAt: now } });
      const session = await tx.session.create({
        data: {
          userId: user.id,
          deviceId: device.deviceId,
          deviceName: device.deviceName ?? null,
          platform: device.platform,
          ip,
          createdAt: now,
          lastSeenAt: now,
          newDeviceUntil: isNewDevice && config.limits.newDeviceCapHours > 0
            ? new Date(now.getTime() + config.limits.newDeviceCapHours * HOUR)
            : null,
        },
      });
      await audit(tx, {
        actorType: 'user', actorId: user.id, action: 'auth.login', targetType: 'session', targetId: session.id, ip,
        meta: { deviceName: device.deviceName ?? null, platform: device.platform, newDevice: isNewDevice },
      });
      const tokens = await this.issueTokens(tx, user.id, session.id);
      return { session, tokens };
    });
    void session;
    return tokens;
  }

  private async issueTokens(tx: Pick<AppContext['prisma'], 'refreshToken'>, userId: string, sessionId: string): Promise<AuthTokens> {
    const { config } = this.ctx;
    const refreshToken = `${sessionId}.${randomToken(32)}`;
    await tx.refreshToken.create({
      data: {
        sessionId,
        tokenHash: sha256(refreshToken),
        expiresAt: new Date(this.ctx.now().getTime() + config.REFRESH_TOKEN_TTL_DAYS * 24 * HOUR),
      },
    });
    const accessToken = this.app.jwt.sign({ sub: userId, sid: sessionId }, { expiresIn: config.ACCESS_TOKEN_TTL_SECONDS });
    return { accessToken, refreshToken, accessTokenExpiresIn: config.ACCESS_TOKEN_TTL_SECONDS };
  }

  /** Rotates the refresh token. Re-use of an old token means it was stolen: the whole session is revoked. */
  async refresh(refreshToken: string, ip: string | null): Promise<AuthTokens> {
    const { prisma } = this.ctx;
    const now = this.ctx.now();
    const row = await prisma.refreshToken.findUnique({ where: { tokenHash: sha256(refreshToken) }, include: { session: true } });
    if (!row) throw unauthorized('Session not found. Please log in again.');
    if (row.session.revokedAt) throw unauthorized('This device was logged out. Please log in again.', 'session_revoked');
    const claimed = row.usedAt
      ? { count: 0 }
      : await prisma.refreshToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: now } });
    if (claimed.count === 0) {
      await prisma.$transaction([
        prisma.session.update({ where: { id: row.sessionId }, data: { revokedAt: now, revokeReason: 'refresh_token_reuse' } }),
        prisma.auditLog.create({
          data: { actorType: 'system', action: 'auth.refresh_reuse_detected', targetType: 'session', targetId: row.sessionId, ip, actorId: row.session.userId },
        }),
      ]);
      throw unauthorized('For your safety we logged this device out. Please log in again.', 'refresh_reused');
    }
    if (row.expiresAt <= now) throw unauthorized('Your session expired. Please log in again.', 'refresh_expired');
    await prisma.session.update({ where: { id: row.sessionId }, data: { lastSeenAt: now, ip } });
    return this.issueTokens(prisma, row.session.userId, row.sessionId);
  }

  async revokeSession(userId: string, sessionId: string, reason: string, ip: string | null) {
    const { prisma } = this.ctx;
    const res = await prisma.session.updateMany({
      where: { id: sessionId, userId, revokedAt: null },
      data: { revokedAt: this.ctx.now(), revokeReason: reason },
    });
    if (res.count) await audit(prisma, { actorType: 'user', actorId: userId, action: 'auth.session_revoked', targetType: 'session', targetId: sessionId, ip, meta: { reason } });
    return res.count > 0;
  }
}
