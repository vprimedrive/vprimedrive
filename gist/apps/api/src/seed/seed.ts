import argon2 from 'argon2';
import type { PrismaClient } from '@prisma/client';
import { sha256 } from '../lib/hash';

/** Demo accounts. Every seed user logs in with OTP 123456 and pays with PIN 111111. */
export const SEED_USERS = [
  { username: 'victor', phone: '+2348030000001', displayName: 'Victor Okafor', bio: 'Lagos · always on gist', kycTier: 2 },
  { username: 'amaka', phone: '+2348030000002', displayName: 'Amaka Eze', bio: 'Designer. Ask me for jollof.', kycTier: 2 },
  { username: 'tunde', phone: '+2348030000003', displayName: 'Tunde Bakare', bio: null, kycTier: 1 },
  {
    username: 'shop_ade', phone: '+2348030000004', displayName: "Ade's Gadget Shop", bio: 'Phones & accessories · Computer Village, Ikeja',
    kycTier: 3, isBusiness: true, verifiedBusiness: true,
  },
] as const;

export const SEED_PIN = '111111';

export async function seed(prisma: PrismaClient, log: (m: string) => void = console.log) {
  const pinHash = await argon2.hash(SEED_PIN, { type: argon2.argon2id });
  const users: Record<string, { id: string }> = {};
  for (const u of SEED_USERS) {
    const data = {
      username: u.username,
      displayName: u.displayName,
      bio: u.bio,
      kycTier: u.kycTier,
      isBusiness: 'isBusiness' in u ? u.isBusiness : false,
      verifiedBusiness: 'verifiedBusiness' in u ? u.verifiedBusiness : false,
      pinHash,
      pinFailedAttempts: 0,
      pinLockedUntil: null,
      status: 'ACTIVE' as const,
    };
    const row = await prisma.user.upsert({
      where: { phone: u.phone },
      update: data,
      create: { ...data, phone: u.phone, phoneHash: sha256(u.phone), createdAt: new Date(Date.now() - 400 * 86_400_000) },
    });
    users[u.username] = row;
    log(`  @${u.username.padEnd(9)} ${u.phone}  tier ${u.kycTier}`);
  }
  return users;
}
