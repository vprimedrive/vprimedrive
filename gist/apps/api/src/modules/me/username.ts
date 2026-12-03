import { Prisma } from '@prisma/client';
import { validateUsername, USERNAME_CHANGE_COOLDOWN_DAYS } from '@gist/shared';
import type { AppContext } from '../../context';
import { AppError, conflict } from '../../lib/errors';
import { audit } from '../../lib/audit';

const DAY = 86_400_000;

export class UsernameService {
  constructor(private ctx: AppContext) {}

  async check(raw: string, forUserId?: string): Promise<{ username: string; available: boolean; reason?: string; message?: string }> {
    const v = validateUsername(raw);
    const username = v.ok ? v.username : raw.trim().toLowerCase().replace(/^@/, '');
    if (!v.ok) return { username, available: false, reason: v.problem, message: v.message };
    const taken = await this.ctx.prisma.user.findUnique({ where: { username }, select: { id: true } });
    if (taken && taken.id !== forUserId) return { username, available: false, reason: 'taken', message: `@${username} is taken.` };
    const held = await this.ctx.prisma.usernameHistory.findFirst({
      where: { username, heldUntil: { gt: this.ctx.now() }, ...(forUserId ? { NOT: { userId: forUserId } } : {}) },
    });
    if (held) return { username, available: false, reason: 'held', message: `@${username} was recently used. Try another.` };
    return { username, available: true };
  }

  async claim(userId: string, raw: string, ip: string | null) {
    const { prisma, config } = this.ctx;
    const now = this.ctx.now();
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
    const c = await this.check(raw, userId);
    if (!c.available) {
      if (c.reason === 'taken' || c.reason === 'held') throw conflict('username_taken', c.message!);
      throw new AppError(400, 'username_invalid', c.message!, { problem: c.reason });
    }
    if (user.username === c.username) return user;
    if (user.username && user.usernameChangedAt) {
      const availableAt = new Date(user.usernameChangedAt.getTime() + USERNAME_CHANGE_COOLDOWN_DAYS * DAY);
      if (availableAt > now)
        throw conflict('username_change_cooldown', `You can change your username once every ${USERNAME_CHANGE_COOLDOWN_DAYS} days.`, {
          availableAt: availableAt.toISOString(),
        });
    }
    try {
      return await prisma.$transaction(async (tx) => {
        if (user.username) {
          await tx.usernameHistory.create({
            data: { userId, username: user.username, releasedAt: now, heldUntil: new Date(now.getTime() + config.USERNAME_HOLD_DAYS * DAY) },
          });
        }
        const updated = await tx.user.update({
          where: { id: userId },
          data: { username: c.username, ...(user.username ? { usernameChangedAt: now } : {}) },
        });
        await audit(tx, {
          actorType: 'user', actorId: userId, action: user.username ? 'username.changed' : 'username.claimed',
          targetType: 'user', targetId: userId, ip, meta: { from: user.username, to: c.username },
        });
        return updated;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw conflict('username_taken', `@${c.username} is taken.`);
      throw e;
    }
  }
}
