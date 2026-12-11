/**
 * Scenario calculators. All outputs are hypothetical projections based on the stated
 * assumptions — never guaranteed outcomes. Money in minor units; rates as annual percentages.
 */
import type { Minor } from '@/lib/money';

export interface GrowthPoint {
  year: number;
  balance: Minor;
  contributed: Minor;
  growth: Minor;
}

/** Monthly-compounded growth with monthly contributions at month end. */
export function compoundGrowth(principal: Minor, monthlyContribution: Minor, annualRatePct: number, years: number): GrowthPoint[] {
  const r = annualRatePct / 100 / 12;
  const out: GrowthPoint[] = [{ year: 0, balance: principal, contributed: principal, growth: 0 }];
  let balance = principal;
  let contributed = principal;
  for (let m = 1; m <= Math.min(years, 80) * 12; m++) {
    balance = balance * (1 + r) + monthlyContribution;
    contributed += monthlyContribution;
    if (m % 12 === 0) out.push({ year: m / 12, balance: Math.round(balance), contributed, growth: Math.round(balance - contributed) });
  }
  return out;
}

export interface DebtInput {
  name: string;
  balance: Minor;
  aprPct: number;
  minPayment: Minor;
}

export interface DebtPlan {
  months: number | null; // null = never paid off with this budget
  totalInterest: Minor;
  payoffOrder: { name: string; month: number }[];
  schedule: { month: number; remaining: Minor }[];
}

/** Avalanche (highest APR first) or snowball (smallest balance first) payoff simulation, capped at 50 years. */
export function debtPayoff(debts: DebtInput[], monthlyBudget: Minor, strategy: 'avalanche' | 'snowball' = 'avalanche'): DebtPlan {
  const ds = debts.filter((d) => d.balance > 0).map((d) => ({ ...d, remaining: d.balance }));
  const minTotal = ds.reduce((s, d) => s + d.minPayment, 0);
  if (ds.length === 0) return { months: 0, totalInterest: 0, payoffOrder: [], schedule: [] };
  if (monthlyBudget < minTotal) return { months: null, totalInterest: 0, payoffOrder: [], schedule: [] };
  let month = 0;
  let totalInterest = 0;
  const payoffOrder: { name: string; month: number }[] = [];
  const schedule: { month: number; remaining: Minor }[] = [];
  while (ds.some((d) => d.remaining > 0) && month < 600) {
    month++;
    for (const d of ds) {
      if (d.remaining <= 0) continue;
      const interest = Math.round((d.remaining * d.aprPct) / 100 / 12);
      d.remaining += interest;
      totalInterest += interest;
    }
    let budget = monthlyBudget;
    for (const d of ds) {
      if (d.remaining <= 0) continue;
      const pay = Math.min(d.minPayment, d.remaining, budget);
      d.remaining -= pay;
      budget -= pay;
    }
    const order = ds
      .filter((d) => d.remaining > 0)
      .sort((a, b) => (strategy === 'avalanche' ? b.aprPct - a.aprPct : a.remaining - b.remaining));
    for (const d of order) {
      if (budget <= 0) break;
      const pay = Math.min(d.remaining, budget);
      d.remaining -= pay;
      budget -= pay;
    }
    for (const d of ds) {
      if (d.remaining <= 0 && !payoffOrder.some((p) => p.name === d.name)) payoffOrder.push({ name: d.name, month });
    }
    schedule.push({ month, remaining: ds.reduce((s, d) => s + Math.max(0, d.remaining), 0) });
    // Detect non-amortizing debt (payments do not cover interest).
    if (month > 12 && schedule[month - 1]!.remaining >= schedule[month - 13]!.remaining) return { months: null, totalInterest, payoffOrder, schedule };
  }
  return { months: ds.every((d) => d.remaining <= 0) ? month : null, totalInterest, payoffOrder, schedule };
}

export interface FiResult {
  fiNumber: Minor;
  years: number | null;
  progress: number;
}

/** Financial independence using a safe-withdrawal-rate rule of thumb (default 4%). */
export function financialIndependence(
  currentInvested: Minor,
  annualExpenses: Minor,
  monthlySavings: Minor,
  realReturnPct = 5,
  withdrawalRatePct = 4,
): FiResult {
  const fiNumber = Math.round(annualExpenses / (withdrawalRatePct / 100));
  if (fiNumber <= 0) return { fiNumber: 0, years: 0, progress: 1 };
  const progress = Math.min(1, currentInvested / fiNumber);
  if (currentInvested >= fiNumber) return { fiNumber, years: 0, progress: 1 };
  const r = realReturnPct / 100 / 12;
  let balance = currentInvested;
  for (let m = 1; m <= 1200; m++) {
    balance = balance * (1 + r) + monthlySavings;
    if (balance >= fiNumber) return { fiNumber, years: m / 12, progress };
  }
  return { fiNumber, years: null, progress };
}

/** Months of saving needed for a purchase, and the opportunity cost of buying now vs investing. */
export function largePurchase(price: Minor, saved: Minor, monthlySavings: Minor, annualReturnPct: number, years = 10) {
  const gap = Math.max(0, price - saved);
  const monthsToSave = gap === 0 ? 0 : monthlySavings > 0 ? Math.ceil(gap / monthlySavings) : null;
  const futureValueIfInvested = Math.round(price * (1 + annualReturnPct / 100) ** years);
  return { gap, monthsToSave, opportunityCost: futureValueIfInvested - price, futureValueIfInvested };
}

/** Annual impact of an income change after an estimated effective tax/deduction rate. */
export function incomeChange(currentAnnual: Minor, newAnnual: Minor, effectiveRatePct: number) {
  const deltaGross = newAnnual - currentAnnual;
  const deltaNet = Math.round(deltaGross * (1 - effectiveRatePct / 100));
  return { deltaGross, deltaNet, monthlyNet: Math.round(deltaNet / 12), pct: currentAnnual > 0 ? deltaGross / currentAnnual : null };
}

/** Net worth projection from current net worth, monthly savings and expected annual return. */
export function netWorthProjection(netWorth: Minor, monthlySavings: Minor, annualReturnPct: number, years: number) {
  return compoundGrowth(netWorth, monthlySavings, annualReturnPct, years);
}
