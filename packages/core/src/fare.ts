import { divRoundHalfUp, type Kobo } from "./money";

/**
 * Pricing rules. Mirrors the columns of public.fare_configurations /
 * public.fare_snapshots. Amounts are kobo; durations are seconds.
 */
export interface FareConfig {
  baseFareKobo: Kobo;
  /** Price of one minute of qualifying (active) driving. Default ₦300 = 30000 kobo. */
  ratePerMinuteKobo: Kobo;
  minimumFareKobo: Kobo;
  bookingFeeKobo: Kobo;
  /** Platform commission in basis points: 2000 = 20%. */
  commissionBps: number;
  /** Charged per minute the driver waits at pickup beyond the free waiting period. */
  waitingRatePerMinuteKobo: Kobo;
  freeWaitingSeconds: number;
  /** A stop shorter than this keeps the meter running (e.g. traffic lights). */
  stationaryGraceSeconds: number;
  /** Speed at or above which the vehicle counts as moving. */
  movementSpeedThresholdMps: number;
  /** GPS fixes less accurate than this are discarded. */
  maxGpsAccuracyM: number;
  /** Implied speeds above this are treated as impossible jumps (spoofing/glitches). */
  maxPlausibleSpeedMps: number;
  /** Gaps between fixes longer than this only count if displacement proves movement. */
  maxGpsGapSeconds: number;
  cancellationFeeKobo: Kobo;
  searchRadiusKm: number;
  offerTimeoutSeconds: number;
}

export const DEFAULT_FARE_CONFIG: FareConfig = {
  baseFareKobo: 0,
  ratePerMinuteKobo: 30000, // ₦300 per active driving minute
  minimumFareKobo: 0,
  bookingFeeKobo: 0,
  commissionBps: 1000, // 10%: e.g. ₦4,500 ride → ₦450 platform, ₦4,050 driver
  waitingRatePerMinuteKobo: 0,
  freeWaitingSeconds: 300,
  stationaryGraceSeconds: 90,
  movementSpeedThresholdMps: 1.4,
  maxGpsAccuracyM: 50,
  maxPlausibleSpeedMps: 55,
  maxGpsGapSeconds: 60,
  cancellationFeeKobo: 50000,
  searchRadiusKm: 5,
  offerTimeoutSeconds: 30,
};

/**
 * Metered fare: (active ms / 60 000) × rate, computed in integers and
 * rounded half-up to the nearest kobo. Mirrors public.metered_fare_kobo().
 */
export function meteredFareKobo(activeMs: number, ratePerMinuteKobo: Kobo): Kobo {
  return divRoundHalfUp(Math.round(activeMs) * ratePerMinuteKobo, 60000);
}

export function waitingFeeKobo(waitingMs: number, config: Pick<FareConfig, "freeWaitingSeconds" | "waitingRatePerMinuteKobo">): Kobo {
  const billable = Math.max(0, Math.round(waitingMs) - config.freeWaitingSeconds * 1000);
  return divRoundHalfUp(billable * config.waitingRatePerMinuteKobo, 60000);
}

export interface FareBreakdown {
  activeMs: number;
  baseFareKobo: Kobo;
  meteredFareKobo: Kobo;
  waitingFeeKobo: Kobo;
  bookingFeeKobo: Kobo;
  subtotalKobo: Kobo;
  minimumFareApplied: boolean;
  totalKobo: Kobo;
  /** booking fee + commission% of the ride portion */
  commissionKobo: Kobo;
  driverEarningKobo: Kobo;
}

/** Final fare. Mirrors public.compute_fare_breakdown(). */
export function computeFareBreakdown(
  input: { activeMs: number; waitingMs?: number },
  config: FareConfig,
): FareBreakdown {
  const metered = meteredFareKobo(input.activeMs, config.ratePerMinuteKobo);
  const waiting = waitingFeeKobo(input.waitingMs ?? 0, config);
  const subtotal = config.baseFareKobo + metered + waiting + config.bookingFeeKobo;
  const minimumFareApplied = subtotal < config.minimumFareKobo;
  const total = minimumFareApplied ? config.minimumFareKobo : subtotal;
  const ridePortion = Math.max(0, total - config.bookingFeeKobo);
  const commission = Math.min(total, divRoundHalfUp(ridePortion * config.commissionBps, 10000) + config.bookingFeeKobo);
  return {
    activeMs: Math.round(input.activeMs),
    baseFareKobo: config.baseFareKobo,
    meteredFareKobo: metered,
    waitingFeeKobo: waiting,
    bookingFeeKobo: config.bookingFeeKobo,
    subtotalKobo: subtotal,
    minimumFareApplied,
    totalKobo: total,
    commissionKobo: commission,
    driverEarningKobo: total - commission,
  };
}

/** Upfront estimate shown before booking, from an estimated duration. */
export function estimateFareKobo(estimatedDurationSeconds: number, config: FareConfig): Kobo {
  return computeFareBreakdown({ activeMs: estimatedDurationSeconds * 1000 }, config).totalKobo;
}

/** Convert a fare_configurations / fare_snapshots DB row into a FareConfig. */
export function fareConfigFromRow(row: Record<string, unknown>): FareConfig {
  const n = (k: string, fallback: number) => (row[k] === null || row[k] === undefined ? fallback : Number(row[k]));
  const d = DEFAULT_FARE_CONFIG;
  return {
    baseFareKobo: n("base_fare_kobo", d.baseFareKobo),
    ratePerMinuteKobo: n("rate_per_minute_kobo", d.ratePerMinuteKobo),
    minimumFareKobo: n("minimum_fare_kobo", d.minimumFareKobo),
    bookingFeeKobo: n("booking_fee_kobo", d.bookingFeeKobo),
    commissionBps: n("commission_bps", d.commissionBps),
    waitingRatePerMinuteKobo: n("waiting_rate_per_minute_kobo", d.waitingRatePerMinuteKobo),
    freeWaitingSeconds: n("free_waiting_seconds", d.freeWaitingSeconds),
    stationaryGraceSeconds: n("stationary_grace_seconds", d.stationaryGraceSeconds),
    movementSpeedThresholdMps: n("movement_speed_threshold_mps", d.movementSpeedThresholdMps),
    maxGpsAccuracyM: n("max_gps_accuracy_m", d.maxGpsAccuracyM),
    maxPlausibleSpeedMps: n("max_plausible_speed_mps", d.maxPlausibleSpeedMps),
    maxGpsGapSeconds: n("max_gps_gap_seconds", d.maxGpsGapSeconds),
    cancellationFeeKobo: n("cancellation_fee_kobo", d.cancellationFeeKobo),
    searchRadiusKm: n("search_radius_km", d.searchRadiusKm),
    offerTimeoutSeconds: n("offer_timeout_seconds", d.offerTimeoutSeconds),
  };
}
