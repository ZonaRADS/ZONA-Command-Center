import { describe, expect, it } from 'vitest';
import type { Employer, Habit, HabitLog, Sale, BizExpense, Shift, WithId, Holding, InvestmentTx, RobloxFinance } from '@/data/types';
import { profitAndLoss, breakEven, linearForecast } from '@/domain/business';
import { positions } from '@/domain/investments';
import { compoundGrowth, debtPayoff, financialIndependence } from '@/domain/calculators';
import { DEVEX_MINIMUM_ROBUX, approval, freshness, robloxFinanceSummary, robuxToUsdMinor, unusualDecline } from '@/domain/roblox';
import { currentPayPeriod, estimatePaycheck, goalStatus, habitStats } from '@/domain/work';

const R = { start: '2026-12-01', end: '2026-12-31' };

describe('business P&L', () => {
  const sale = (s: Partial<Sale>): Sale => ({ businessId: 'b', date: '2026-12-05', item: 'x', quantity: 1, amount: 10000, fees: 300, cogs: 2000, stage: 'completed', ...s });
  it('excludes pending/quoted sales and nets refunds', () => {
    const pl = profitAndLoss(
      [sale({}), sale({ stage: 'pending' as Sale['stage'] }), sale({ stage: 'refunded', amount: 5000, cogs: 0, fees: 0 })],
      [{ businessId: 'b', date: '2026-12-06', category: 'advertising', amount: 1000 } as BizExpense],
      R,
      0.25,
    );
    expect(pl.revenue).toBe(15000);
    expect(pl.refunds).toBe(5000);
    expect(pl.netRevenue).toBe(10000);
    expect(pl.grossProfit).toBe(8000);
    expect(pl.netProfit).toBe(8000 - 300 - 1000);
    expect(pl.taxReserve).toBe(Math.round(6700 * 0.25));
    expect(pl.orders).toBe(2);
  });
  it('computes break-even units and refuses impossible margins', () => {
    expect(breakEven(100000, 5000, 3000).units).toBe(50);
    expect(breakEven(100000, 3000, 3000).units).toBeNull();
  });
  it('linear forecast continues a straight line', () => {
    expect(linearForecast([10, 20, 30], 2).map(Math.round)).toEqual([40, 50]);
  });
});

describe('investments (average cost)', () => {
  const h: WithId<Holding>[] = [{ id: 'h', symbol: 'VTI', name: 'VTI', assetType: 'etf', priceSource: 'manual' }];
  it('realizes gains against average cost basis', () => {
    const txs: InvestmentTx[] = [
      { holdingId: 'h', date: '2026-01-01', kind: 'buy', quantity: 10, price: 10000, fees: 0 },
      { holdingId: 'h', date: '2026-02-01', kind: 'buy', quantity: 10, price: 20000, fees: 0 },
      { holdingId: 'h', date: '2026-03-01', kind: 'sell', quantity: 5, price: 30000, fees: 100 },
    ];
    const p = positions(h, txs).get('h')!;
    expect(p.quantity).toBe(15);
    expect(p.costBasis).toBe(225000);
    expect(p.realized).toBe(150000 - 100 - 75000);
  });
  it('clamps overselling instead of going negative', () => {
    const p = positions(h, [{ holdingId: 'h', date: '2026-01-01', kind: 'buy', quantity: 1, price: 100, fees: 0 }, { holdingId: 'h', date: '2026-01-02', kind: 'sell', quantity: 5, price: 100, fees: 0 }]).get('h')!;
    expect(p.quantity).toBe(0);
  });
});

describe('calculators', () => {
  it('compound growth with 0% equals contributions', () => {
    const g = compoundGrowth(100000, 10000, 0, 2);
    expect(g.at(-1)!.balance).toBe(100000 + 24 * 10000);
  });
  it('avalanche never pays more interest than snowball', () => {
    const debts = [
      { name: 'Card', balance: 500000, aprPct: 24, minPayment: 10000 },
      { name: 'Car', balance: 200000, aprPct: 6, minPayment: 10000 },
    ];
    const a = debtPayoff(debts, 60000, 'avalanche');
    const s = debtPayoff(debts, 60000, 'snowball');
    expect(a.months).not.toBeNull();
    expect(a.totalInterest).toBeLessThanOrEqual(s.totalInterest);
    expect(debtPayoff(debts, 1000).months).toBeNull(); // below minimums
  });
  it('FI number uses the withdrawal rate', () => {
    expect(financialIndependence(0, 4000000, 0).fiNumber).toBe(100000000);
  });
});

describe('roblox', () => {
  it('values Robux at the DevEx rate and enforces the minimum', () => {
    expect(robuxToUsdMinor(30000, 0.0038)).toBe(11400);
    const entries = [
      { date: '2026-12-01', kind: 'earned', robux: 40000 },
      { date: '2026-12-02', kind: 'ad_spend', robux: 5000 },
    ] as RobloxFinance[];
    const s = robloxFinanceSummary(entries, 0.0038);
    expect(s.eligibleBalance).toBe(35000);
    expect(s.devexEligible).toBe(35000 >= DEVEX_MINIMUM_ROBUX);
  });
  it('approval and freshness', () => {
    expect(approval(90, 10)).toBeCloseTo(0.9);
    expect(approval(0, 0)).toBeNull();
    const now = Date.UTC(2026, 11, 11, 12);
    expect(freshness(now - 10 * 60_000, 5, now)).toBe('fresh');
    expect(freshness(now - 2 * 3600_000, 5, now)).toBe('stale');
    expect(freshness(null, 5, now)).toBe('never');
  });
  it('flags unusual declines only on meaningful averages', () => {
    expect(unusualDecline(40, 100)).toBe(true);
    expect(unusualDecline(2, 5)).toBe(false);
  });
});

describe('employment', () => {
  const emp: Employer = { name: 'E', position: 'P', payType: 'hourly', rate: 2000, overtimeMultiplier: 1.5, overtimeThresholdWeekly: 40, payFrequency: 'biweekly', estDeductionRate: 0.2, active: true };
  const shifts: Shift[] = ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'].map((date) => ({ employerId: 'e', date, hours: 9 }));
  it('computes overtime per calendar week', () => {
    const est = estimatePaycheck(emp, shifts, '2026-12-07', '2026-12-20');
    expect(est.regularHours).toBe(40);
    expect(est.overtimeHours).toBe(5);
    expect(est.gross).toBe(40 * 2000 + 5 * 3000);
    expect(est.estNet).toBe(est.gross - Math.round(est.gross * 0.2));
  });
  it('derives the biweekly period from the next payday', () => {
    expect(currentPayPeriod({ payFrequency: 'biweekly', nextPayDate: '2026-12-18' }, '2026-12-11')).toEqual({ start: '2026-12-04', end: '2026-12-17' });
    expect(currentPayPeriod({ payFrequency: 'semimonthly' }, '2026-12-20')).toEqual({ start: '2026-12-16', end: '2026-12-31' });
  });
});

describe('habits and goals', () => {
  const h: WithId<Habit> = { id: 'h', name: 'Gym', schedule: 'custom', days: [1, 3, 5], active: true, createdDate: '2026-11-01' };
  it('streaks skip unscheduled days and today does not break the streak', () => {
    const logs: HabitLog[] = ['2026-12-02', '2026-12-04', '2026-12-07', '2026-12-09'].map((date) => ({ habitId: 'h', date }));
    const s = habitStats(h, logs, '2026-12-11'); // Friday not yet checked
    expect(s.current).toBe(4);
    expect(s.doneToday).toBe(false);
  });
  it('goal pace compares progress to linear expectation, including decreasing goals', () => {
    const g = { startValue: 0, currentValue: 50, targetValue: 100, startDate: '2026-01-01', targetDate: '2026-12-31', status: 'active' as const };
    expect(goalStatus(g, '2026-12-01').pace).toBe('behind');
    expect(goalStatus({ ...g, currentValue: 95 }, '2026-12-01').pace).toBe('on_track');
    const debt = { startValue: 10000, currentValue: 4000, targetValue: 0, startDate: '2026-01-01', targetDate: '2026-12-31', status: 'active' as const };
    expect(goalStatus(debt, '2026-07-01').progress).toBeCloseTo(0.6);
  });
});
