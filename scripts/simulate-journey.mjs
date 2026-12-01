#!/usr/bin/env node
/**
 * End-to-end WAKA journey against a real Supabase backend, using the
 * same public API the apps use (anon key + user sessions, no service role):
 *
 *   register passenger → approve a driver → driver online → request ride →
 *   accept → arrive → start → simulated GPS (move / stop / move) with a live
 *   meter → end trip → server-calculated fare → simulated payment →
 *   transaction visible to the admin.
 *
 * Usage:
 *   SUPABASE_URL=... SUPABASE_ANON_KEY=... node scripts/simulate-journey.mjs [--move 30 --stop 20 --move2 20]
 * Requires the demo seed (admin@waka.test etc.) and simulation_enabled = true.
 * Note: it approves the seeded pending driver (kelechi@waka.test) the first time.
 */
import { createClient } from "@supabase/supabase-js";

const URL = process.env.SUPABASE_URL ?? process.env.EXPO_PUBLIC_SUPABASE_URL;
const KEY = process.env.SUPABASE_ANON_KEY ?? process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
if (!URL || !KEY) { console.error("Set SUPABASE_URL and SUPABASE_ANON_KEY"); process.exit(1); }
const arg = (name, d) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? Number(process.argv[i + 1]) : d; };
const MOVE1 = arg("move", 30), STOP = arg("stop", 20), MOVE2 = arg("move2", 20), SPEED = arg("speed", 10);
const PASSWORD = "WAKA123!";
const naira = (k) => `₦${(Number(k) / 100).toLocaleString("en-NG", { minimumFractionDigits: 2 })}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const step = (n, msg) => console.log(`\n\x1b[32m[${n}]\x1b[0m ${msg}`);

async function session(email, password = PASSWORD) {
  const c = createClient(URL, KEY, { auth: { persistSession: false } });
  const { error } = await c.auth.signInWithPassword({ email, password });
  if (error) throw new Error(`${email}: ${error.message}`);
  return c;
}
async function call(c, fn, args) {
  const { data, error } = await c.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

const PICKUP = { lat: 6.4281, lng: 3.4216, address: "Eko Hotel & Suites, Victoria Island" };
const DROPOFF = { lat: 6.4474, lng: 3.472, address: "Admiralty Way, Lekki Phase 1" };

async function main() {
  step(1, "Register a new passenger");
  const email = `rider+${Date.now()}@example.com`;
  const passenger = createClient(URL, KEY, { auth: { persistSession: false } });
  const { data: su, error: suErr } = await passenger.auth.signUp({ email, password: PASSWORD, options: { data: { full_name: "Journey Rider" } } });
  let rider = passenger;
  if (suErr || !su.session) {
    console.log(`  Sign-up needs email confirmation on this project (${suErr?.message ?? "no session"}); using chioma@waka.test instead.`);
    rider = await session("chioma@waka.test");
  } else {
    await call(rider, "complete_onboarding", { p_full_name: "Journey Rider", p_phone: "+2348000000000", p_intended_mode: "passenger" });
    console.log(`  Registered ${email}`);
  }

  step(2, "Approve a driver (admin dashboard action)");
  const admin = await session("admin@waka.test");
  const { data: kel } = await admin.from("v_drivers").select("user_id,status,full_name").eq("email", "kelechi@waka.test").single();
  if (kel.status === "pending_review") { await call(admin, "admin_review_driver", { p_driver_id: kel.user_id, p_action: "approve" }); console.log(`  Approved ${kel.full_name}`); }
  else console.log(`  ${kel.full_name} is already ${kel.status}`);

  step(3, "Driver goes online");
  const driver = await session("kelechi@waka.test");
  await call(driver, "driver_set_online", { p_online: true, p_lat: PICKUP.lat + 0.004, p_lng: PICKUP.lng + 0.002 });
  console.log("  Online near the pickup point");

  step(4, "Passenger sees nearby drivers and requests a ride");
  const near = await call(rider, "nearby_drivers", { p_lat: PICKUP.lat, p_lng: PICKUP.lng });
  console.log(`  ${near.length} drivers nearby; requesting ${kel.full_name} specifically`);
  const req = await call(rider, "request_ride", {
    p_pickup_lat: PICKUP.lat, p_pickup_lng: PICKUP.lng, p_pickup_address: PICKUP.address,
    p_dropoff_lat: DROPOFF.lat, p_dropoff_lng: DROPOFF.lng, p_dropoff_address: DROPOFF.address,
    p_est_duration_s: 900, p_est_distance_m: 7000, p_preferred_driver_id: kel.user_id,
  });
  console.log(`  Request ${req.ride_request_id.slice(0, 8)} — estimate ${naira(req.estimate.est_fare_kobo)} at ${naira(req.estimate.rate_per_minute_kobo)}/min`);

  step(5, "Driver accepts");
  let offer;
  for (let i = 0; i < 10 && !offer; i++) { offer = (await call(driver, "get_my_offers"))[0]; if (!offer) await sleep(1000); }
  if (!offer) throw new Error("Driver never received the offer");
  const { trip_id } = await call(driver, "respond_to_offer", { p_offer_id: offer.offer_id, p_accept: true });
  console.log(`  Trip ${trip_id.slice(0, 8)} created`);

  step(6, "Driver arrives and starts the trip");
  await call(driver, "driver_mark_arrived", { p_trip_id: trip_id });
  await call(driver, "driver_start_trip", { p_trip_id: trip_id });

  step(7, `Simulated GPS: move ${MOVE1}s → stop ${STOP}s → move ${MOVE2}s at ${SPEED} m/s`);
  let lat = PICKUP.lat, lng = PICKUP.lng;
  const plan = [...Array(MOVE1 / 2).fill(SPEED), ...Array(STOP / 2).fill(0), ...Array(MOVE2 / 2).fill(SPEED)];
  const send = async (speed) => {
    lat += (speed * 2 * Math.cos(Math.PI / 4)) / 111320; lng += (speed * 2 * Math.sin(Math.PI / 4)) / (111320 * Math.cos((lat * Math.PI) / 180));
    return call(driver, "ingest_trip_locations", { p_trip_id: trip_id, p_points: [{ lat, lng, t: Date.now(), speed, accuracy: 5 }], p_source: "simulator" });
  };
  await send(0);
  for (const speed of plan) {
    await sleep(2000);
    const m = await send(speed);
    const view = await call(rider, "get_trip_view", { p_trip_id: trip_id }); // passenger sees the same meter
    process.stdout.write(`\r  ${String(m.meter_state).padEnd(7)} active ${(m.active_ms / 1000).toFixed(0).padStart(3)}s  fare ${naira(view.trip.current_fare_kobo).padStart(10)}   `);
  }

  step(8, "Driver ends the trip — backend recalculates the fare");
  const ended = await call(driver, "driver_end_trip", { p_trip_id: trip_id });
  const b = ended.breakdown;
  console.log(`  Active ${b.active_ms / 1000}s × ${naira(b.rate_per_minute_kobo)}/min = ${naira(b.metered_fare_kobo)}; total ${naira(b.total_kobo)}`);
  console.log(`  Commission ${naira(b.commission_kobo)} · driver earns ${naira(b.driver_earning_kobo)}`);

  step(9, "Passenger funds the WAKA wallet and pays from it");
  const topup = await call(rider, "create_wallet_topup", { p_amount_kobo: Math.max(500000, Number(b.total_kobo) + 100000) });
  await call(rider, "simulate_wallet_topup", { p_topup_id: topup.id });
  const before = await call(rider, "get_my_wallet");
  console.log(`  Wallet funded: ${naira(topup.amount_kobo)} → balance ${naira(before.balance_kobo)}`);
  const driverBefore = (await call(driver, "get_my_wallet")).balance_kobo;
  const paid = await call(rider, "pay_trip_with_wallet", { p_trip_id: trip_id });
  console.log(`  Paid ${naira(b.total_kobo)} from wallet (${paid.reference}) → passenger balance ${naira(paid.balance_kobo)}`);
  const driverAfter = (await call(driver, "get_my_wallet")).balance_kobo;
  console.log(`  Driver wallet: ${naira(driverBefore)} → ${naira(driverAfter)} (+${naira(driverAfter - driverBefore)} = fare − ${b.commission_bps / 100}% commission)`);

  step(10, "Admin dashboard sees the completed transaction");
  const { data: tx } = await admin.from("v_transactions").select("type,direction,amount_kobo,user_name").eq("trip_id", trip_id);
  tx.forEach((t) => console.log(`  ${t.type.padEnd(15)} ${t.direction.padEnd(6)} ${naira(t.amount_kobo).padStart(10)}  ${t.user_name ?? "WAKA platform"}`));

  step(11, "Driver withdraws to a bank account");
  const { data: acct } = await driver.from("payout_accounts").select("user_id").maybeSingle();
  if (!acct) await call(driver, "save_payout_account", { p_bank_code: "058", p_bank_name: "Guaranty Trust Bank", p_account_number: "0123456780", p_account_name: "KELECHI UCHE" });
  if (driverAfter >= 100000) {
    const wd = await call(driver, "request_withdrawal", { p_amount_kobo: 100000 });
    console.log(`  Withdrawal of ${naira(100000)}: ${wd.status}${wd.status === "paid" ? " (automatic payout)" : " (awaiting finance approval)"}`);
  } else console.log(`  Balance below the ₦1,000 minimum withdrawal; skipped.`);
  await call(driver, "driver_set_online", { p_online: false });
  console.log("\n\x1b[32mJourney complete.\x1b[0m Open the admin dashboard → Rides to see the trip, GPS trace and ledger.");
}

main().catch((e) => { console.error(`\n\x1b[31mFailed:\x1b[0m ${e.message}`); process.exit(1); });
