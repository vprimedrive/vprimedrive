# Gist

**Chat + money for Nigeria.** Find people by `@username`, chat with them, and send money right inside the chat.

> **Prototype. No real money moves.** Payments, bank transfers and KYC run on mock providers by default.
> Never enter real card numbers, bank passwords, BVNs or NINs.

The app's name lives in one place: [`packages/shared/src/app-identity.json`](packages/shared/src/app-identity.json)
(`APP_NAME`, share domain, URL scheme). The API, the mobile app and the Expo config all read it.

## Build status

| Stage | What | Status |
|---|---|---|
| 1 | Monorepo, docker-compose, DB schema + migrations, OTP + @username auth, PIN, sessions, seed | ✅ done |
| 2 | Contacts (username / QR / link), DMs, groups, realtime, read receipts, media, offline queue | next |
| 3 | Wallet core: double-entry ledger, virtual-account funding (mock webhook), send to @username, limits, history | |
| 4 | Bank transfers: bank list, resolve, confirm, transfer, status, reversal, Paystack test-mode adapter | |
| 5 | In-chat money: money bubbles, request money, split bill, QR pay | |
| 6 | Safe-Buy escrow + disputes, Ajo circles, scam shields, verified business badge | |
| 7 | Admin panel, low-data mode, rate limits, audit log views, error/empty states, dark mode polish | |

## Layout

```
gist/
├── apps/
│   ├── api/        Fastify + TypeScript + Zod + Prisma (PostgreSQL), Redis (optional)
│   └── mobile/     Expo SDK 58 + React Native + Expo Router + React Query + Zustand
├── packages/
│   └── shared/     Types, Zod schemas, username rules, ₦/kobo helpers, app identity
├── docs/           GO-LIVE.md (what real money needs), design notes
├── docker-compose.yml   Postgres 16, Redis 7, MinIO
└── scripts/dev.sh       `npm run dev`
```

## Quick start

Needs Node 20+ and Docker.

```bash
cd gist
npm install
npm run dev
```

`npm run dev` copies `.env.example` to `apps/api/.env` if missing, starts Postgres/Redis/MinIO with Docker,
applies migrations, then runs the API (port 4000) and the Expo dev server side by side.

Load the demo accounts (safe to run again):

```bash
npm run db:seed
```

| User | Phone | KYC | Notes |
|---|---|---|---|
| `@victor` | 0803 000 0001 | Tier 2 | |
| `@amaka` | 0803 000 0002 | Tier 2 | |
| `@tunde` | 0803 000 0003 | Tier 1 | |
| `@shop_ade` | 0803 000 0004 | Tier 3 | Verified business |

Every seed user logs in with OTP **`123456`** and pays with PIN **`111111`**. In dev, *every* OTP is `123456` and
the API prints it to the console. (New users can't pick `111111` as a PIN; it's too easy to guess. Seed users get it so the demo is easy.)

Without Docker: run Postgres 16 on `localhost:5432` (user/password `gist`, databases `gist` and `gist_test`)
and optionally Redis on `:6379`, then `npm run db:migrate && npm run dev:api`.

## Run the app on your phone

1. Install **Expo Go** on an Android phone (or use an Android emulator).
2. Put the phone and your computer on the same Wi-Fi.
3. `npm run dev` (or `npm run dev:mobile` with the API already running) and scan the QR code with Expo Go.

The app finds the API automatically: it uses the same LAN IP that Expo Go loaded the app from, on port 4000.
If that doesn't work (some routers isolate devices, or you use a tunnel), set the API address yourself:

```bash
# find your computer's LAN IP: `ipconfig` on Windows, `ipconfig getifaddr en0` on macOS, `hostname -I` on Linux
EXPO_PUBLIC_API_URL=http://192.168.1.10:4000 npm run dev:mobile
```

An Android emulator reaches your computer at `http://10.0.2.2:4000`. Allow port 4000 through your firewall.

## Tests

```bash
npm test
```

Runs the shared-package unit tests and the API tests (Vitest + Supertest) against a real Postgres database
(`TEST_DATABASE_URL`, default `gist_test`, wiped on every run). Stage 1 covers:

* Username rules (length, characters, first letter, reserved words) and case-insensitive uniqueness, including two people racing for the same name.
* One username change per 30 days; a released name is held for 30 days so nobody can grab it to impersonate you.
* OTP: wrong codes, reuse, expiry, 5-attempt limit, 5-requests-per-hour limit.
* Refresh-token rotation; replaying an old refresh token logs the device out (theft detection).
* Device sessions list and remote logout; the first device is trusted, later unseen devices get the 24-hour new-device flag.
* PIN: argon2id hash, locks after 5 wrong tries, needs the current PIN to change, rejects easy PINs.

Later stages add the ledger, concurrency, idempotency, reversal, escrow, Ajo and limit tests listed in the brief.

## Environment variables

See [`.env.example`](.env.example). Nothing secret is committed; `apps/api/.env` is git-ignored.

| Variable | Purpose |
|---|---|
| `DATABASE_URL`, `TEST_DATABASE_URL` | Postgres for the app and for tests |
| `REDIS_URL` | Rate limits (and later presence + queues). Optional: falls back to in-memory |
| `JWT_ACCESS_SECRET` | Signs 15-minute access tokens. Use `openssl rand -hex 32` |
| `OTP_PEPPER` | Keys the HMAC that OTP codes are stored under |
| `OTP_PROVIDER`, `PAYMENT_PROVIDER`, `KYC_PROVIDER` | `mock` (default). `PAYMENT_PROVIDER=paystack` arrives in stage 4 |
| `PAYSTACK_SECRET_KEY` | Paystack **test** key (`sk_test_…`) only |
| `LIMIT_TIER*_DAILY`, `LIMIT_TIER*_PER_TX` | KYC limits in **kobo** (₦1 = 100 kobo) |
| `NEW_DEVICE_DAILY_CAP`, `NEW_DEVICE_CAP_HOURS` | CBN new-device rule: ₦20,000 for 24 hours |
| `PIN_MAX_ATTEMPTS`, `PIN_LOCK_MINUTES` | PIN lockout |
| `EXPO_PUBLIC_API_URL` | Optional override for where the mobile app finds the API |

## API (stage 1)

All routes are under `/v1` and return `{ error: { code, message, details? } }` on failure.

| Method | Path | |
|---|---|---|
| POST | `/auth/otp/request` | `{ phone }`: sends the code (mock: 123456) |
| POST | `/auth/otp/verify` | `{ phone, code, device }`: signs up or logs in; returns tokens + `needsUsername`, `needsPin` |
| POST | `/auth/refresh` | `{ refreshToken }`: rotates the refresh token |
| POST | `/auth/logout` | Logs this device out |
| GET | `/usernames/check?username=` | Live availability check |
| GET | `/users/:username` | Public profile |
| GET / PATCH | `/me` | Profile and privacy settings |
| PUT | `/me/username` | Claim or change the @username |
| PUT | `/me/pin`, POST `/me/pin/verify` | Set/change and check the transaction PIN |
| GET | `/me/sessions` | Logged-in devices |
| DELETE | `/me/sessions/:id`, POST `/me/sessions/logout-others` | Remote logout |

## Architecture in short

* **Auth.** Phone + OTP. A 15-minute JWT access token carries the user and the device-session id; every request
  checks that the session is still live, so remote logout takes effect at once. Refresh tokens are random,
  stored as SHA-256 hashes, single-use and rotated; replaying a used one revokes the session.
* **Providers behind interfaces.** `OtpProvider` today; `PaymentProvider` and `KycProvider` follow in stages 3–4,
  each with a mock (default) and, for payments, a Paystack test-mode adapter.
* **Money rules** (from stage 3): integer kobo only, double-entry ledger, idempotency keys on every money-moving
  call, row locks so parallel sends can't overdraw, webhook signatures checked and each event processed once.
* **Audit log.** Logins, username changes, PIN changes and lockouts are written to `audit_logs`, inside the
  same transaction as the change where there is one.
* **Clock injection.** The API takes a `now()` function, so tests can move time to check cooldowns, OTP expiry,
  PIN lockouts and (later) escrow auto-release.

Before handling real money, read [docs/GO-LIVE.md](docs/GO-LIVE.md).
