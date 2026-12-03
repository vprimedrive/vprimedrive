import argon2 from 'argon2';
import type { AppContext } from '../context';
import { AppError, forbidden } from './errors';
import { audit } from './audit';

/** Transaction PIN, separate from login. Hashed with argon2id. 5 wrong tries lock outgoing payments. */
export class PinService {
  constructor(private ctx: AppContext) {}

  async setPin(userId: string, pin: string, currentPin: string | undefined, ip: string | null) {
    const { prisma } = this.ctx;
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (user.pinHash) {
      if (!currentPin) throw new AppError(400, 'current_pin_required', 'Enter your current PIN to change it.');
      await this.verify(userId, currentPin, ip);
    }
    if (/^(\d)\1{5}$/.test(pin) || pin === '123456' || pin === '654321')
      throw new AppError(400, 'pin_too_simple', 'Pick a PIN that is harder to guess.');
    const pinHash = await argon2.hash(pin, { type: argon2.argon2id });
    await prisma.user.update({ where: { id: userId }, data: { pinHash, pinFailedAttempts: 0, pinLockedUntil: null } });
    await audit(prisma, { actorType: 'user', actorId: userId, action: user.pinHash ? 'pin.changed' : 'pin.set', targetType: 'user', targetId: userId, ip });
  }

  /** Throws unless the PIN is right. Call this before every outgoing payment. */
  async verify(userId: string, pin: string, ip: string | null = null) {
    const { prisma, config } = this.ctx;
    const now = this.ctx.now();
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    if (!user.pinHash) throw forbidden('pin_not_set', 'Set your transaction PIN first.');
    if (user.pinLockedUntil && user.pinLockedUntil > now)
      throw forbidden('pin_locked', 'Too many wrong PINs. Payments are locked for now.', { lockedUntil: user.pinLockedUntil.toISOString() });
    const ok = await argon2.verify(user.pinHash, pin);
    if (ok) {
      if (user.pinFailedAttempts > 0 || user.pinLockedUntil)
        await prisma.user.update({ where: { id: userId }, data: { pinFailedAttempts: 0, pinLockedUntil: null } });
      return;
    }
    // Atomic increment, so parallel wrong guesses are all counted.
    const updated = await prisma.user.update({ where: { id: userId }, data: { pinFailedAttempts: { increment: 1 } } });
    if (updated.pinFailedAttempts >= config.PIN_MAX_ATTEMPTS) {
      const lockedUntil = new Date(now.getTime() + config.PIN_LOCK_MINUTES * 60_000);
      await prisma.user.update({ where: { id: userId }, data: { pinLockedUntil: lockedUntil, pinFailedAttempts: 0 } });
      await audit(prisma, { actorType: 'system', actorId: userId, action: 'pin.locked', targetType: 'user', targetId: userId, ip, meta: { lockedUntil: lockedUntil.toISOString() } });
      throw forbidden('pin_locked', 'Too many wrong PINs. Payments are locked for now.', { lockedUntil: lockedUntil.toISOString() });
    }
    throw forbidden('pin_incorrect', 'Wrong PIN.', { attemptsLeft: config.PIN_MAX_ATTEMPTS - updated.pinFailedAttempts });
  }
}
