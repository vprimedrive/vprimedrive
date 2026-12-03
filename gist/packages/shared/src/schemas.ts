import { z } from 'zod';
import { normalizeNgPhone } from './phone';
import { validateUsername, normalizeUsername } from './username';
import { OTP_LENGTH, PIN_LENGTH } from './config';

export const phoneSchema = z
  .string()
  .transform((v, ctx) => {
    const p = normalizeNgPhone(v);
    if (!p) {
      ctx.addIssue({ code: 'custom', message: 'Enter a valid Nigerian phone number' });
      return z.NEVER;
    }
    return p;
  });

export const usernameSchema = z.string().transform((v, ctx) => {
  const r = validateUsername(v);
  if (!r.ok) {
    ctx.addIssue({ code: 'custom', message: r.message, params: { problem: r.problem } });
    return z.NEVER;
  }
  return r.username;
});

export const usernameLookupSchema = z.string().min(1).max(40).transform(normalizeUsername);

export const otpCodeSchema = z.string().regex(new RegExp(`^\\d{${OTP_LENGTH}}$`), 'Enter the 6-digit code');
export const pinSchema = z.string().regex(new RegExp(`^\\d{${PIN_LENGTH}}$`), 'PIN must be 6 digits');

export const deviceSchema = z.object({
  deviceId: z.string().min(8).max(128),
  deviceName: z.string().max(80).optional(),
  platform: z.enum(['android', 'ios', 'web', 'other']).default('other'),
});

export const otpRequestSchema = z.object({ phone: phoneSchema });
export const otpVerifySchema = z.object({ phone: phoneSchema, code: otpCodeSchema, device: deviceSchema });
export const refreshSchema = z.object({ refreshToken: z.string().min(20) });
export const claimUsernameSchema = z.object({ username: usernameSchema });

export const privacySchema = z.object({
  whoCanMessage: z.enum(['EVERYONE', 'CONTACTS']).optional(),
  lastSeenVisibility: z.enum(['EVERYONE', 'CONTACTS', 'NOBODY']).optional(),
});

export const updateProfileSchema = z
  .object({
    displayName: z.string().trim().min(1).max(50).optional(),
    bio: z.string().trim().max(160).optional(),
    avatarUrl: z.string().url().max(500).nullable().optional(),
    lowDataMode: z.boolean().optional(),
  })
  .merge(privacySchema);

export const setPinSchema = z.object({ pin: pinSchema, currentPin: pinSchema.optional() });
export const verifyPinSchema = z.object({ pin: pinSchema });

export type OtpVerifyInput = z.infer<typeof otpVerifySchema>;
export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
