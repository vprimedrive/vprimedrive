/** Shapes the API returns, shared with the mobile app. */
export type KycTier = 0 | 1 | 2 | 3;

export interface PublicUser {
  id: string;
  username: string | null;
  displayName: string;
  avatarUrl: string | null;
  bio: string | null;
  isBusiness: boolean;
  verifiedBusiness: boolean;
  kycTier: KycTier;
  createdAt: string;
}

export interface MeUser extends PublicUser {
  phone: string;
  whoCanMessage: 'EVERYONE' | 'CONTACTS';
  lastSeenVisibility: 'EVERYONE' | 'CONTACTS' | 'NOBODY';
  hasPin: boolean;
  lowDataMode: boolean;
  usernameChangeAvailableAt: string | null;
  shareLink: string | null;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  accessTokenExpiresIn: number;
}

export interface DeviceSession {
  id: string;
  deviceName: string | null;
  platform: string;
  ip: string | null;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
  newDeviceUntil: string | null;
}

export interface ApiErrorBody {
  error: { code: string; message: string; details?: unknown };
}
