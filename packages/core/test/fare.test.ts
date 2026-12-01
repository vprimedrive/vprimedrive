import { describe, expect, it } from "vitest";
import {
  DEFAULT_FARE_CONFIG,
  computeFareBreakdown,
  divRoundHalfUp,
  estimateFareKobo,
  formatNaira,
  meteredFareKobo,
  nairaToKobo,
  waitingFeeKobo,
} from "../src";

const RATE_300 = nairaToKobo(300);

describe("money", () => {
  it("formats kobo as naira", () => {
    expect(formatNaira(30000)).toBe("₦300");
    expect(formatNaira(1800000)).toBe("₦18,000");
    expect(formatNaira(83)).toBe("₦0.83");
    expect(formatNaira(150050)).toBe("₦1,500.50");
    expect(formatNaira(0, { alwaysDecimals: true })).toBe("₦0.00");
  });
  it("rounds half up with integers only", () => {
    expect(divRoundHalfUp(5, 2)).toBe(3);
    expect(divRoundHalfUp(4, 3)).toBe(1);
    expect(() => divRoundHalfUp(0.5, 2)).toThrow();
  });
});

describe("metered fare at the default ₦300/min", () => {
  it("defaults to ₦300 per active minute", () => {
    expect(DEFAULT_FARE_CONFIG.ratePerMinuteKobo).toBe(30000);
  });
  it.each([
    [10, 50],
    [30, 150],
    [60, 300],
    [600, 3000],
    [5 * 60, 1500],
    [15 * 60, 4500],
    [20 * 60, 6000],
    [30 * 60, 9000],
    [60 * 60, 18000],
  ])("%i seconds costs ₦%i", (seconds, naira) => {
    expect(meteredFareKobo(seconds * 1000, RATE_300)).toBe(naira * 100);
  });
  it("prorates per second at other rates (₦50/min)", () => {
    const r = nairaToKobo(50);
    expect(meteredFareKobo(1000, r)).toBe(83); // ₦0.83
    expect(meteredFareKobo(30000, r)).toBe(2500);
    expect(meteredFareKobo(600000, r)).toBe(50000);
  });
  it("has no floating point drift summing many seconds", () => {
    expect(meteredFareKobo(3_600_000 * 5, RATE_300)).toBe(9_000_000);
    expect(meteredFareKobo(1234567, RATE_300)).toBe(617284); // 1234.567 s × 5 kobo/ms… = 617283.5 → half up
  });
});

describe("fare breakdown", () => {
  const cfg = { ...DEFAULT_FARE_CONFIG };
  it("matches pure metered fare with default config", () => {
    const b = computeFareBreakdown({ activeMs: 600_000 }, cfg);
    expect(b.totalKobo).toBe(300000);
    expect(b.commissionKobo).toBe(30000); // 10%
    expect(b.driverEarningKobo).toBe(270000);
    expect(b.commissionKobo + b.driverEarningKobo).toBe(b.totalKobo);
  });
  it("applies base, booking, waiting and minimum fare", () => {
    const c = {
      ...cfg,
      baseFareKobo: 20000,
      bookingFeeKobo: 10000,
      minimumFareKobo: 100000,
      waitingRatePerMinuteKobo: 5000,
      freeWaitingSeconds: 120,
    };
    const short = computeFareBreakdown({ activeMs: 60_000, waitingMs: 0 }, c);
    expect(short.subtotalKobo).toBe(20000 + 30000 + 10000);
    expect(short.minimumFareApplied).toBe(true);
    expect(short.totalKobo).toBe(100000);
    // platform keeps booking fee + 10% of the rest
    expect(short.commissionKobo).toBe(10000 + 9000);

    const waited = computeFareBreakdown({ activeMs: 600_000, waitingMs: 300_000 }, c);
    expect(waited.waitingFeeKobo).toBe(15000); // 3 billable minutes × ₦50
    expect(waited.totalKobo).toBe(20000 + 300000 + 15000 + 10000);
  });
  it("splits a ₦4,500 ride: ₦450 to WAKA, ₦4,050 to the driver", () => {
    const b = computeFareBreakdown({ activeMs: 15 * 60_000 }, cfg); // 15 min × ₦300
    expect(b.totalKobo).toBe(450000);
    expect(b.commissionKobo).toBe(45000);
    expect(b.driverEarningKobo).toBe(405000);
  });
  it("estimates from duration", () => {
    expect(estimateFareKobo(20 * 60, cfg)).toBe(600000);
  });
  it("waiting fee is zero inside the free period", () => {
    expect(waitingFeeKobo(60_000, { freeWaitingSeconds: 300, waitingRatePerMinuteKobo: 5000 })).toBe(0);
  });
});
