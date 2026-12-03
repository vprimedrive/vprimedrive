import type { User } from '@prisma/client';
import { shareLink, USERNAME_CHANGE_COOLDOWN_DAYS, type MeUser, type PublicUser, type KycTier } from '@gist/shared';

const DAY = 86_400_000;

export function toPublicUser(u: User): PublicUser {
  return {
    id: u.id,
    username: u.username,
    displayName: u.displayName || (u.username ? `@${u.username}` : 'New user'),
    avatarUrl: u.avatarUrl,
    bio: u.bio,
    isBusiness: u.isBusiness,
    verifiedBusiness: u.verifiedBusiness,
    kycTier: u.kycTier as KycTier,
    createdAt: u.createdAt.toISOString(),
  };
}

export function toMeUser(u: User): MeUser {
  return {
    ...toPublicUser(u),
    phone: u.phone,
    whoCanMessage: u.whoCanMessage,
    lastSeenVisibility: u.lastSeenVisibility,
    hasPin: !!u.pinHash,
    lowDataMode: u.lowDataMode,
    usernameChangeAvailableAt: u.usernameChangedAt
      ? new Date(u.usernameChangedAt.getTime() + USERNAME_CHANGE_COOLDOWN_DAYS * DAY).toISOString()
      : null,
    shareLink: u.username ? shareLink(u.username) : null,
  };
}
