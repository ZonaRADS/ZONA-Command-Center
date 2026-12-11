import { type DateRange, inRange } from '@/lib/dates';
import type { Minor } from '@/lib/money';
import type { RobloxFinance } from '@/data/types';

/** Verified 2026-12: Roblox standard DevEx rate is $0.0038 per earned Robux; minimum 30,000 earned Robux. Configurable in settings. */
export const DEFAULT_DEVEX_RATE = 0.0038;
export const DEFAULT_DEVEX_18_PLUS_RATE = 0.0054;
export const DEVEX_MINIMUM_ROBUX = 30_000;

export function approval(up: number | null | undefined, down: number | null | undefined): number | null {
  if (up === null || up === undefined || down === null || down === undefined) return null;
  const total = up + down;
  return total > 0 ? up / total : null;
}

/** USD value of Robux at a rate, in minor units. */
export function robuxToUsdMinor(robux: number, ratePerRobux: number): Minor {
  return Math.round(robux * ratePerRobux * 100);
}

export interface RobloxFinanceSummary {
  earned: number;
  pending: number;
  spentRobux: number; // ads + dev payments + commissions paid in Robux
  cashedOutRobux: number;
  eligibleBalance: number; // earned - spent - cashed out (never negative)
  devexEligible: boolean;
  estimatedValue: Minor; // eligible balance * DevEx rate (estimate)
  realizedUsd: Minor; // actual cash received from cash-outs
  usdCosts: Minor; // USD-denominated development costs
  netRobux: number;
  profitEstimate: Minor; // realized + estimated eligible value - USD costs
}

export function robloxFinanceSummary(entries: RobloxFinance[], devexRate: number, range?: DateRange): RobloxFinanceSummary {
  let earned = 0;
  let pending = 0;
  let spentRobux = 0;
  let cashedOutRobux = 0;
  let realizedUsd = 0;
  let usdCosts = 0;
  for (const e of entries) {
    if (range && !inRange(e.date, range)) continue;
    switch (e.kind) {
      case 'earned':
        earned += e.robux;
        break;
      case 'pending':
        pending += e.robux;
        break;
      case 'ad_spend':
      case 'dev_payment':
      case 'commission':
        spentRobux += e.robux;
        usdCosts += e.usd ?? 0;
        break;
      case 'dev_cost':
        usdCosts += e.usd ?? 0;
        spentRobux += e.robux;
        break;
      case 'devex_cashout':
        cashedOutRobux += e.robux;
        realizedUsd += e.usd ?? robuxToUsdMinor(e.robux, devexRate);
        break;
    }
  }
  const eligibleBalance = Math.max(0, earned - spentRobux - cashedOutRobux);
  const estimatedValue = robuxToUsdMinor(eligibleBalance, devexRate);
  return {
    earned,
    pending,
    spentRobux,
    cashedOutRobux,
    eligibleBalance,
    devexEligible: eligibleBalance >= DEVEX_MINIMUM_ROBUX,
    estimatedValue,
    realizedUsd,
    usdCosts,
    netRobux: earned - spentRobux,
    profitEstimate: realizedUsd + estimatedValue - usdCosts,
  };
}

export type Freshness = 'fresh' | 'stale' | 'very_stale' | 'never';

export function freshness(lastOkAt: number | null | undefined, intervalMinutes: number, now = Date.now()): Freshness {
  if (!lastOkAt) return 'never';
  const age = now - lastOkAt;
  if (age <= intervalMinutes * 60_000 * 3) return 'fresh';
  if (age <= 6 * 3600_000) return 'stale';
  return 'very_stale';
}

/** Flags an unusual drop: current is below 50% of the trailing average and the average is meaningful. */
export function unusualDecline(current: number | null, trailingAvg: number | null, minAvg = 10): boolean {
  if (current === null || trailingAvg === null || trailingAvg < minAvg) return false;
  return current < trailingAvg * 0.5;
}
