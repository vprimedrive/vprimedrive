<p align="center"><img src="apps/admin/public/logo.png" alt="WAKA" width="240" /></p>

# WAKA

**Move smarter. Pay fairly.** A ride-hailing platform for Nigeria with a GPS-powered fare meter. Passengers and drivers never negotiate: the server calculates the fare from verified driving time.

| Piece | Path | Stack |
|---|---|---|
| Mobile app (Passenger **and** Driver mode in one app) | `apps/mobile` | Expo SDK 58, React Native, Expo Router, TypeScript, React Query |
| Admin dashboard | `apps/admin` | Next.js 16, Tailwind CSS v4, Recharts, Leaflet |
| Backend | `supabase/` | Supabase (Postgres + PostGIS, Auth, Realtime, Storage, Edge Functions), RLS |
| Shared engine | `packages/core` | Fare maths in integer kobo, GPS movement meter, simulator, design tokens |

---

## How the fare works

```
Fare = base fare + (active driving seconds ÷ 60 × rate per minute) + waiting fee + booking fee
       (never less than the minimum fare)
```

* The default rate is **₦300 per active driving minute**, charged per second (10 s = ₦50, 10 min = ₦3,000, 60 min = ₦18,000). Admins can change it.
* All money is **integer kobo** with half-up rounding. No floating point is used for money.
* The meter starts when the driver taps **Start trip**. The driver's phone streams GPS fixes and the **server** decides what counts:
  * **Moving** (speed at or above the threshold, default 1.4 m/s): counts.
  * **Stopped**: the first *grace period* (default 90 s) still counts, so traffic lights don't interrupt the meter. After that the meter **pauses** and **resumes** when the car moves again.
  * **Rejected** fixes: poor accuracy, duplicate or out-of-order timestamps, future timestamps, impossible jumps (spoofing). Suspicious trips are **flagged** for admin review.
  * Long GPS gaps only count when the car's position shows it actually moved.
* When the trip ends, the server **recomputes the whole trace** and writes the final breakdown. Drivers cannot edit fares; clients have no write access to trips or payments.
* Pricing is **versioned**. A request locks in the configuration it was quoted with (`fare_snapshots`), so price changes only affect new trips.
* Commission: the platform keeps the booking fee plus the commission % of the rest. **Default 10%**: a ₦4,500 ride gives ₦450 to WAKA and ₦4,050 to the driver. Admins can change it under *Fare configuration*.

The algorithm lives in two mirrored implementations, both tested against the same numbers: `packages/core/src/meter.ts` (reference and client display) and `public.meter_step()` in `supabase/migrations` (authoritative).

## WAKA Wallet

Every user has one Naira wallet, for both Passenger and Driver mode.

| Who | What happens |
|---|---|
| Passenger | **Fund wallet** (Paystack card, bank transfer or USSD, or a saved card in one tap) → balance shows on Home, Payments and Wallet → **pay rides from the wallet** in one tap. Card checkout is still available. |
| Driver | When a ride is paid (by wallet *or* card), **fare − commission** is credited to the driver's wallet instantly, e.g. +₦4,050 for a ₦4,500 ride. |
| Driver | **Withdraw**: add a payout bank account (the name is verified with Paystack) and withdraw. Amounts up to the **automatic payout limit** (default ₦50,000) are sent straight away with **Paystack Transfers**. Larger ones wait for finance approval in the dashboard. |
| WAKA (owner) | Keeps the commission. The dashboard's **Wallets** page shows every balance, top-ups and activity, with audited manual adjustments. |

Money rules: wallet balances can never go negative. Every movement is a ledger entry (`wallet_entries`) with an idempotency key, so a retried webhook can never credit twice, and every balance equals the sum of its entries (this is tested). Withdrawn funds are **held** from the wallet when requested. A rejected or failed transfer returns them automatically.

**Refunds** (from *Support & disputes*): **Refund to wallet** is instant. **Refund to card** goes back to the original Paystack card through the Paystack Refund API (3–10 business days). The platform funds refunds; driver earnings are not clawed back automatically.

---

## Family & friends

Passengers can save up to **3 people** (Profile → Family & friends): children, parents, a spouse or friends.
Pick one under **"Who's riding?"** when booking, or tap their name on the home screen, and choose any pickup point. That makes school runs easy.

- Every ride booked for someone else gets a **secret 4-digit WAKA code**. Only the booker can see it (send it with **Send to Ada**).
  The driver **cannot start the trip** without entering it, so a child only gets into the right car.
- Drivers are told who they're picking up, whether it's a child, and who booked. They can call the rider or the booker.
- The booker follows the ride live from the **"Ada's ride"** card on the home screen. Their own app isn't taken over, so they can book for several people at once.
  The fare is paid by the booker (wallet or card).
- Only one active ride per person. Contacts are private to their owner and can only be changed through server functions.

## Book a previous driver again + messages

- **My drivers** (Profile, home chips, Trips tab, or any receipt) lists every driver you've completed a trip with, with live status (online, on a trip, offline) and distance.
- **Book again** sends a **direct request** that only that driver receives, **with no distance limit**, and they get 2 minutes to answer.
  If they decline or don't answer, the request ends (it never silently goes to strangers). You then get **Find the nearest driver instead** or **Message**.
- **Messages**: passengers and drivers who've completed a trip together can chat in the app. A quick "🙋 Are you available?" button
  lets the driver answer "✅ Yes" or "⏳ Not right now" in one tap, with a notification (and push on phones) each time.
  Nobody else can read or post in a chat, and phone numbers aren't shared through it.

## Quick start

> **Fastest test run (local, needs Docker):** `bash scripts/setup-local.sh`. It starts Supabase, loads the demo data and writes both apps' `.env` files. Then run `pnpm admin` and `pnpm mobile`.

### 0. Prerequisites
Node 20+, pnpm 10 (`corepack enable`), the Supabase CLI (`npx supabase`) and Docker (only for a local Supabase). To use the app on a phone, install **Expo Go**, or build a development build.

```bash
pnpm install
```

### 1. Backend (Supabase)

**Option A: local (Docker)**
```bash
npx supabase start          # prints API URL, anon key, service_role key
npx supabase db reset       # applies supabase/migrations/* and supabase/seed.sql
```

**Option B: Supabase cloud (free tier is fine)**
1. Create a project, then `npx supabase link --project-ref <ref>`
2. `npx supabase db push` applies the migrations.
3. Load the demo data: open *SQL Editor*, paste `supabase/seed.sql`, and run it. Alternatively, run `psql "<connection string>" -f supabase/seed.sql`.
4. In *Authentication → Providers → Email*, turn off "Confirm email" while testing, or confirm sign-ups by email.

Enable these in the dashboard:
* **Realtime**: the migration adds the tables to `supabase_realtime`.
* **pg_cron** (optional): expired ride offers are swept every minute. Clients also expire them lazily, so it works without it.

### 2. Admin dashboard
```bash
cp apps/admin/.env.example apps/admin/.env.local   # set URL + anon key
pnpm admin                                         # http://localhost:3000
```
Sign in as **admin@waka.test / WAKA123!**

### 3. Mobile app
```bash
cp apps/mobile/.env.example apps/mobile/.env       # set URL + anon key
pnpm mobile                                        # scan the QR code with Expo Go
```
On a physical phone, use your computer's **LAN IP** (e.g. `http://192.168.0.10:54321`), not `localhost`.

**Two ways to put WAKA on a phone:**

| | Expo Go (quickest) | Installable WAKA app (APK) |
|---|---|---|
| How | Install *Expo Go*, run `pnpm mobile`, scan the QR | `cd apps/mobile && npx eas-cli@latest build -p android --profile preview`, then open the link on your phone and install |
| Background driver tracking | No. Keep the app open during trips | **Yes** (allow location "All the time") |
| Push notifications | In-app only | Yes (with `EAS_PROJECT_ID`) |
| Native Google map tiles on Android | Yes | Set `GOOGLE_MAPS_ANDROID_KEY` |

`--profile development` builds a dev client that also live-reloads from `pnpm mobile`. iOS builds need an Apple developer account (`-p ios`).

---

## Demo accounts (password `WAKA123!`)

| Email | Role |
|---|---|
| admin@waka.test | Super admin (dashboard) |
| chioma@, tunde@, amaka@, emeka@, fatima@waka.test | Passengers |
| musa@, ngozi@, segun@waka.test | Approved drivers (Segun is on a live trip with Amaka) |
| dayo@waka.test | Passenger **and** approved driver (try the mode switcher) |
| kelechi@waka.test | Driver **pending review** (approve him from the dashboard) |
| bola@waka.test | Driver **rejected** |
| ibrahim@waka.test | Driver **suspended** |
| yemi@waka.test | Driver application **incomplete** |

The seed also includes fare configuration history (v1 at ₦250, v2 at ₦300 active, plus an Abuja-specific rate), two weeks of completed trips with payments and a consistent ledger, a failed payment, a flagged trip, withdrawals, support tickets and a dispute.

---

## Testing the whole journey

### On two phones (or a phone and a simulator)
1. **Phone A**: sign up as a new passenger.
2. **Phone B**: sign up and choose *Drive*. Complete registration (personal info, ID & licence, vehicle, documents) and submit.
3. **Admin**: go to *Drivers*, filter *Pending review*, open the driver, check the documents and click **Approve**.
4. **Phone B**: tap *Switch to Driver Mode*, then **Go online**.
5. **Phone A**: tap *Where to?*, pick a destination, choose the driver or "nearest", and **Request**.
6. **Phone B**: the request appears with a countdown. Tap **Accept**, then **I've arrived**, then **Start trip**.
7. Drive (or use the simulator below) and watch the **live fare** on both phones. They show the same numbers.
8. **Phone B**: tap **End trip**. The server finalises the fare.
9. **Phone A**: tap **Pay**. In simulated mode this uses a demo checkout. The trip becomes *Completed*.
10. **Admin**: the trip, GPS trace, breakdown and ledger entries appear under *Rides* and *Finance*.

### On one phone (developer simulation)
With `EXPO_PUBLIC_ENABLE_DEV_TOOLS=true` and **Settings → Developer simulation mode** on in the dashboard (the default with the seed):
1. Sign in with a demo passenger (one tap on the welcome screen).
2. Open the 🔧 **Developer tools** and tap **Place demo drivers near me**.
3. Request a ride. On the *Finding your driver* screen, tap **Accept as driver**.
4. On the trip screen, the simulation panel offers *Driver arrives*, then *Driver starts trip (+ simulate GPS)*.
5. Watch the fare climb. Tap **Stop moving**: the meter keeps counting for the 90 s grace period, then pauses. Tap **Resume moving** to start it again. You can change the speed.
6. Tap **Driver ends trip**, then **Pay**.

Simulated GPS fixes go through exactly the same validation as real ones and are labelled `source = simulator`. The server refuses every simulation call when simulation mode is off, and it can only act for **demo** accounts on the caller's own trip.

### Testing the wallet
1. Passenger: *Payments* tab (or the balance chip on Home) → **Fund wallet** → pick ₦5,000 → pay. In demo mode this is a simulated checkout.
2. Take a ride (any of the flows above). At the end, **WAKA Wallet** is preselected at checkout → **Pay from wallet**.
3. Driver: *Earnings* shows the wallet balance credited with the fare minus 10%. Tap **Withdraw**, add a bank account, and withdraw ₦1,000. Under the automatic limit it is paid instantly (a demo payout in simulated mode).
4. Admin: open *Wallets*, *Withdrawals* (try **Reject** on a large request: the money returns to the driver's wallet) and *Support & disputes* (refund a disputed trip to the wallet).

### Headless end-to-end script
```bash
SUPABASE_URL=... SUPABASE_ANON_KEY=... pnpm simulate -- --move 30 --stop 20 --move2 20
```
This registers a passenger, approves Kelechi, takes him online, requests a ride, accepts it, streams GPS (moving, then stopped, then moving) while printing the live meter, ends the trip, pays, and lists the resulting ledger rows as seen by the admin.

---

## Automated tests
```bash
pnpm test        # both suites
pnpm test:core   # vitest: fare maths (incl. the ₦4,500 → ₦450/₦4,050 split), meter, Paystack signature (33 tests)
pnpm test:db     # throwaway Postgres+PostGIS: migrations + seed + ~190 SQL assertions (journey, simulator, wallet, family & friends, rebooking & messages)
```
`supabase/tests/run.sh` needs PostgreSQL 15+ with PostGIS installed locally (e.g. `apt install postgresql-16-postgis-3`). It emulates only the parts of Supabase that the migrations touch (`supabase/tests/supabase_shim.sql`).

The database suite covers every case in the product spec (§16), labelled 1 to 22 in `supabase/tests/01_journey.test.sql`: registration, unapproved drivers blocked, discovery, atomic acceptance (a second driver cannot take the same ride), tracking, the meter increasing, pausing and resuming, exact final fare, payment and idempotent verification, earnings and commission, fare changes not affecting existing trips, admin authorisation, and drivers unable to manipulate fares. It also covers spoofing, duplicate GPS, expiry and re-dispatch, no-drivers fallback, the simulator's guard rails, and RLS on views.

---

## Connecting real services

### Paystack (test mode first)
Deploying everything: `npx supabase link --project-ref <ref>`, fill in `supabase/functions/.env`, then `bash scripts/deploy-functions.sh`. Manual steps:
1. Copy `supabase/functions/.env.example` to `supabase/functions/.env` and set `PAYSTACK_SECRET_KEY=sk_test_…` and `PAYSTACK_CALLBACK_URL=waka://payment-complete`.
2. Deploy:
   ```bash
   npx supabase secrets set --env-file supabase/functions/.env
   npx supabase functions deploy payments-initialize payments-verify payments-add-card maps
   npx supabase functions deploy paystack-webhook send-push --no-verify-jwt
   ```
3. In the Paystack dashboard (*Settings → API Keys & Webhooks*), set the webhook URL to `https://<project>.supabase.co/functions/v1/payments/paystack-webhook`.
4. In the admin dashboard, go to *Settings* and set **Payments mode** to **Paystack**.
5. **Automatic payouts**: in Paystack, enable Transfers, fund your Paystack balance, and **disable "Confirm transfers before sending (OTP)"** under *Settings → Preferences* so the API can send payouts. Set the automatic payout limit in WAKA *Settings*. Transfer results arrive through the same webhook (`transfer.success`, `transfer.failed`, `transfer.reversed`).
6. **Card refunds** use the Paystack Refund API from *Support & disputes → Refund to card*.
7. **Test without the checkout page:** with a `sk_test_` key and developer simulation on, `POST /functions/v1/payments/dev-test-charge` (signed in) pays your own wallet top-up (`{"kind":"wallet_topup","amount_kobo":200000}`) or trip (`{"kind":"trip","trip_id":"…"}`) with Paystack's official test card. It is refused with a live key.
8. Demo accounts use `@waka.test` emails, which Paystack rejects; the server sends `name.<id>@example.com` for those instead, so receipts never reach a stranger.

How it works: the amount always comes from the database. Webhooks are authenticated by **HMAC-SHA512** and re-verified with Paystack's API. Settlement (`finalize_payment`) is idempotent and rejects amount mismatches. Saved cards are stored only as Paystack **authorization tokens** in a table that clients cannot read. No card numbers or CVVs ever touch WAKA. `simulate_payment` is refused in Paystack mode, so production never has fake successes.

### Maps (works without a key)
- **No key needed:** the `maps` edge function uses free **OpenStreetMap** data: **OSRM** for real road routes and distances
  (free-flow times × `MAPS_DURATION_FACTOR`, default 1.5, for city traffic) and **Photon** for place search.
  Photon refuses requests from Supabase's servers, so the app searches Photon directly from the phone and falls back to built-in popular places if that fails too.
  Android builds without a Google key show an OpenStreetMap map (Leaflet bundled in the app, in a WebView) instead of Google Maps.
  Its tiles come from the `tiles` edge function (`/functions/v1/tiles/{z}/{x}/{y}.png`): Geoapify when `GEOAPIFY_API_KEY` is set, else OpenStreetMap, cached on the phone for a week.
  `/functions/v1/tiles/debug` shows what each tile provider answers.
- **Geoapify (recommended, free, no card):** set `GEOAPIFY_API_KEY` as an edge-function secret. Free tier: 3,000 requests/day, commercial use allowed.
  It gives reliable search, addresses and traffic-aware road routes from the server. Provider order: Google → Geoapify → OpenStreetMap; each falls through to the next if it isn't configured or refuses.
- **Google:** set `GOOGLE_MAPS_API_KEY` as an edge-function secret (Places API (New), Routes API, Geocoding API)
  for live-traffic ETAs and Google search, and `GOOGLE_MAPS_ANDROID_KEY` / `GOOGLE_MAPS_IOS_KEY` as EAS env vars for native Google map tiles.
- The public OSRM/Photon servers are for light use. For a big launch, self-host them and set `OSRM_URL` / `PHOTON_URL`.

### Push notifications
- **Android push is set up:** Firebase project `waka-84de9`, app `app.waka.mobile`. The FCM v1 service-account key is stored in Expo (EAS credentials), and
  `google-services.json` is an EAS file variable `GOOGLE_SERVICES_JSON` (git-ignored locally). Its Android API key only works for `app.waka.mobile` signed with the EAS keystore.
- New rows in `notifications` trigger the `send-push` edge function (pg_net), which sends through Expo's push service. Ride requests use the high-priority `ride-requests` channel.
- If push isn't available on a device, online drivers still get alerts: the background location service checks for new requests and messages and shows them locally.
  Each notification is shown only once, whichever route delivers it.
- iOS push needs an Apple Developer account (APNs key via `eas credentials`).

### Phone verification
Configure an SMS provider (Twilio, MessageBird, etc.) in Supabase Auth. The *Verify* screen then sends and checks OTPs, and `sync_phone_verification()` marks the profile as verified.

---

## Architecture notes

* **One account, two modes.** `profiles.active_mode` switches between passenger and driver. `set_active_mode('driver')` is refused unless `driver_profiles.status = 'approved'`.
* **Write path = RPCs only.** Every state change goes through a `SECURITY DEFINER` function that checks `auth.uid()`, roles and state (`supabase/migrations/*_functions.sql`). Clients get `SELECT` only, filtered by RLS. The few self-service exceptions are saved places, marking notifications as read, and removing a saved card.
* **Matching**: `request_ride` → `dispatch_offers` finds approved, online, idle drivers within the radius (PostGIS `ST_DWithin`) and offers the ride to the nearest (batch size is configurable). Offers expire after the timeout (default 30 s) and move to the next driver. The search ends with `no_drivers` instead of spinning forever. `respond_to_offer` locks the request row, so exactly one driver can win. Unique indexes stop a driver or passenger from having two active trips.
* **Privacy**: idle driver positions shown to passengers are rounded to about 100 m. Precise location is visible only to the passenger of an active trip. Phone numbers are shared only during active trips. Driver documents are in a private bucket readable only by the driver and admins, through 10-minute signed URLs.
* **Audit**: every admin RPC writes `audit_logs` with before and after values. Pricing changes are visible in *Fare configuration → Version history* and *Audit log*.
* **Rate limiting** on ride requests, GPS ingestion, withdrawals and support tickets.

### Database tables
`profiles, user_roles, admin_users, passenger_profiles, saved_places, driver_profiles, vehicles, driver_documents, driver_locations, service_areas, fare_configurations, fare_snapshots, ride_requests, ride_offers, trips, trip_locations, trip_events, payment_methods, payment_method_secrets, payments, transactions, driver_earnings, platform_commissions, withdrawal_requests, notifications, ratings, support_tickets, disputes, audit_logs, app_settings, rate_limits`, plus `security_invoker` read views (`v_trips`, `v_drivers`, …) for the dashboard.

---

## Before going live
- [ ] Admin → Settings: turn **Developer simulation mode off** and set **Payments mode to Paystack** with live keys.
- [ ] Build the mobile app with `EXPO_PUBLIC_ENABLE_DEV_TOOLS=false` and `EXPO_PUBLIC_DEMO_LOCATION=false`.
- [ ] Do **not** load `seed.sql`. Create your first admin by inserting into `admin_users` and `user_roles` from the SQL editor.
- [ ] Enable email confirmation, configure SMS, and restrict Auth redirect URLs.
- [ ] Set Google Maps keys and Paystack webhooks; enable pg_cron.
- [ ] Payouts are approved and recorded in the dashboard. Send the bank transfer from your bank or Paystack Transfers, then record its reference. Dispute refunds are recorded in the ledger; issue the money back from the Paystack dashboard.

## Known limitations
* **Background driver tracking** runs in installed builds (APK / dev build) with "Always" location permission, using an Android foreground service ("WAKA: you're online") or iOS background location. In Expo Go it falls back to foreground tracking and tells the driver to keep the app open. GPS fixes are queued and retried if the network drops.
* GPS anti-spoofing is heuristic (speed, jumps, timestamps, reported vs actual speed). It flags trips for review rather than blocking them outright.
* Passengers cannot withdraw unused wallet funds to a bank; only drivers have withdrawals. Admins can refund or adjust a passenger's wallet.
* The Paystack payout, card-refund and wallet-funding paths are type-checked and their database side is tested, but they have not been run against Paystack's live API from this repository. Try them with **test keys** first.
