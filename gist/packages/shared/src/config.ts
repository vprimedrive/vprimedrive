/**
 * Product-wide constants. The app's name, share domain and URL scheme live in
 * ONE place, app-identity.json (also read by the Expo config). Change it there
 * and it changes everywhere: API, mobile UI, share links, receipts.
 */
import identity from './app-identity.json';

export const APP_NAME: string = identity.APP_NAME;
export const APP_TAGLINE: string = identity.APP_TAGLINE;
/** Domain used for shareable profile links: https://gist.me/@victor */
export const SHARE_DOMAIN: string = identity.SHARE_DOMAIN;
export const shareLink = (username: string) => `https://${SHARE_DOMAIN}/@${username}`;
/** Deep-link scheme the mobile app registers (gist://u/victor). */
export const APP_SCHEME: string = identity.APP_SCHEME;

export const OTP_LENGTH = 6;
export const PIN_LENGTH = 6;
export const USERNAME_CHANGE_COOLDOWN_DAYS = 30;
export const EDIT_DELETE_WINDOW_MINUTES = 15;
export const MAX_GROUP_MEMBERS = 256;
