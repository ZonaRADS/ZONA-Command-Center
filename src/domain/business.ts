import { type DateRange, type ISODate, addDays, diffDays, inRange, monthKey, monthsBetween } from '@/lib/dates';
import type { Minor } from '@/lib/money';
import type { BizExpense, Invoice, Sale, SaleStage, WithId } from '@/data/types';

/** Stages that represent realized revenue. Pending/active are pipeline, not revenue. */
export const REVENUE_STAGES: ReadonlySet<SaleStage> = new Set(['completed', 'refunded']);
export const PIPELINE_STAGES: SaleStage[] = ['lead', 'quoted', 'pending', 'active'];

export const STAGE_LABELS: Record<SaleStage, string> = {
  lead: 'Lead',
  quoted: 'Quoted',
  pending: 'Pending',
  active: 'Active',
  completed: 'Completed',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

export interface ProfitAndLoss {
  revenue: Minor; // gross completed sales
  refunds: Minor;
  netRevenue: Minor;
  cogs: Minor; // sale-level COGS + COGS expenses
  grossProfit: Minor;
  fees: Minor;
  advertising: Minor;
  operating: Minor; // all other operating expenses
  operatingExpenses: Minor; // fees + advertising + operating
  netProfit: Minor; // before tax
  taxReserve: Minor;
  netAfterTax: Minor;
  grossMargin: number | null;
  netMargin: number | null;
  orders: number;
  avgOrderValue: Minor | null;
  expensesByCategory: Record<string, Minor>;
}

export function profitAndLoss(sales: Sale[], expenses: BizExpense[], range: DateRange, taxReserveRate = 0): ProfitAndLoss {
  let revenue = 0;
  let refunds = 0;
  let saleCogs = 0;
  let saleFees = 0;
  let orders = 0;
  for (const s of sales) {
    if (!REVENUE_STAGES.has(s.stage) || !inRange(s.date, range)) continue;
    revenue += s.amount;
    refunds += s.stage === 'refunded' ? (s.refunded ?? s.amount) : (s.refunded ?? 0);
    saleCogs += s.cogs;
    saleFees += s.fees;
    orders += 1;
  }
  const expensesByCategory: Record<string, Minor> = {};
  for (const e of expenses) {
    if (!inRange(e.date, range)) continue;
    expensesByCategory[e.category] = (expensesByCategory[e.category] ?? 0) + e.amount;
  }
  const cogs = saleCogs + (expensesByCategory.cogs ?? 0);
  const fees = saleFees + (expensesByCategory.fees ?? 0);
  const advertising = expensesByCategory.advertising ?? 0;
  const operating = Object.entries(expensesByCategory)
    .filter(([k]) => k !== 'cogs' && k !== 'fees' && k !== 'advertising' && k !== 'tax')
    .reduce((s, [, v]) => s + v, 0);
  const netRevenue = revenue - refunds;
  const grossProfit = netRevenue - cogs;
  const operatingExpenses = fees + advertising + operating;
  const netProfit = grossProfit - operatingExpenses;
  const taxReserve = Math.max(0, Math.round(netProfit * taxReserveRate));
  return {
    revenue,
    refunds,
    netRevenue,
    cogs,
    grossProfit,
    fees,
    advertising,
    operating,
    operatingExpenses,
    netProfit,
    taxReserve,
    netAfterTax: netProfit - taxReserve,
    grossMargin: netRevenue > 0 ? grossProfit / netRevenue : null,
    netMargin: netRevenue > 0 ? netProfit / netRevenue : null,
    orders,
    avgOrderValue: orders > 0 ? Math.round(revenue / orders) : null,
    expensesByCategory,
  };
}

export interface DailyPoint {
  date: ISODate;
  revenue: Minor;
  profit: Minor;
}

export function dailyRevenue(sales: Sale[], expenses: BizExpense[], range: DateRange): DailyPoint[] {
  const days = Math.min(diffDays(range.end, range.start) + 1, 1000);
  const map = new Map<ISODate, DailyPoint>();
  for (let i = 0; i < days; i++) {
    const d = addDays(range.start, i);
    map.set(d, { date: d, revenue: 0, profit: 0 });
  }
  for (const s of sales) {
    if (!REVENUE_STAGES.has(s.stage)) continue;
    const p = map.get(s.date);
    if (!p) continue;
    const refund = s.stage === 'refunded' ? (s.refunded ?? s.amount) : (s.refunded ?? 0);
    p.revenue += s.amount - refund;
    p.profit += s.amount - refund - s.cogs - s.fees;
  }
  for (const e of expenses) {
    const p = map.get(e.date);
    if (p && e.category !== 'tax') p.profit -= e.amount;
  }
  return [...map.values()];
}

export function monthlyRevenue(sales: Sale[], expenses: BizExpense[], start: ISODate, end: ISODate) {
  const months = monthsBetween(start, end);
  const map = new Map(months.map((m) => [m, { month: m, revenue: 0, expenses: 0, profit: 0 }]));
  for (const s of sales) {
    if (!REVENUE_STAGES.has(s.stage)) continue;
    const p = map.get(monthKey(s.date));
    if (!p) continue;
    const refund = s.stage === 'refunded' ? (s.refunded ?? s.amount) : (s.refunded ?? 0);
    p.revenue += s.amount - refund;
    p.expenses += s.cogs + s.fees;
  }
  for (const e of expenses) {
    const p = map.get(monthKey(e.date));
    if (p && e.category !== 'tax') p.expenses += e.amount;
  }
  for (const p of map.values()) p.profit = p.revenue - p.expenses;
  return [...map.values()];
}

export function pipeline(sales: WithId<Sale>[]): Record<SaleStage, { count: number; value: Minor }> {
  const out = Object.fromEntries(Object.keys(STAGE_LABELS).map((k) => [k, { count: 0, value: 0 }])) as Record<SaleStage, { count: number; value: Minor }>;
  for (const s of sales) {
    out[s.stage].count += 1;
    out[s.stage].value += s.amount;
  }
  return out;
}

/** Units needed to break even: fixed / (price - variable cost). */
export function breakEven(fixedCosts: Minor, unitPrice: Minor, unitVariableCost: Minor): { units: number | null; revenue: Minor | null } {
  const contribution = unitPrice - unitVariableCost;
  if (contribution <= 0) return { units: null, revenue: null };
  const units = Math.ceil(fixedCosts / contribution);
  return { units, revenue: units * unitPrice };
}

/** Ordinary least squares trend over monthly values; returns next n projected values (estimates). */
export function linearForecast(values: number[], n: number): number[] {
  const len = values.length;
  if (len === 0) return Array(n).fill(0);
  if (len === 1) return Array(n).fill(values[0]);
  const xs = values.map((_, i) => i);
  const meanX = (len - 1) / 2;
  const meanY = values.reduce((a, b) => a + b, 0) / len;
  let num = 0;
  let den = 0;
  for (let i = 0; i < len; i++) {
    num += (xs[i]! - meanX) * (values[i]! - meanY);
    den += (xs[i]! - meanX) ** 2;
  }
  const slope = den === 0 ? 0 : num / den;
  const intercept = meanY - slope * meanX;
  return Array.from({ length: n }, (_, i) => Math.max(0, Math.round(intercept + slope * (len + i))));
}

export function outstandingInvoices(invoices: Invoice[], ref: ISODate) {
  let outstanding = 0;
  let overdue = 0;
  let count = 0;
  for (const inv of invoices) {
    if (inv.status !== 'sent') continue;
    outstanding += inv.amount;
    count += 1;
    if (inv.dueDate < ref) overdue += inv.amount;
  }
  return { outstanding, overdue, count };
}
