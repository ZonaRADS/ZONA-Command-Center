import {
  type Cadence,
  type DateRange,
  type ISODate,
  addDays,
  inRange,
  monthKey,
  monthlyFactor,
  monthsBetween,
  nextOccurrence,
  occurrences,
  parseISO,
} from '@/lib/dates';
import type { Minor } from '@/lib/money';
import type { Account, AccountKind, Budget, Category, Recurring, Transaction, WithId } from '@/data/types';

export const LIABILITY_KINDS: ReadonlySet<AccountKind> = new Set(['credit_card', 'personal_loan', 'vehicle_loan', 'other_liability']);
export const LIQUID_KINDS: ReadonlySet<AccountKind> = new Set(['checking', 'savings', 'cash']);

export const ACCOUNT_KIND_LABELS: Record<AccountKind, string> = {
  checking: 'Checking',
  savings: 'Savings',
  cash: 'Cash',
  credit_card: 'Credit card',
  investment: 'Investment',
  retirement: 'Retirement',
  personal_loan: 'Personal loan',
  vehicle_loan: 'Vehicle loan',
  other_asset: 'Other asset',
  other_liability: 'Other liability',
};

export function isLiability(kind: AccountKind): boolean {
  return LIABILITY_KINDS.has(kind);
}

/**
 * Effect of a transaction on an account, in "asset terms" (positive = more money / less debt).
 * Transfers move money between your own accounts and therefore never count as income or expense.
 */
export function assetDelta(tx: Transaction, accountId: string): Minor {
  switch (tx.kind) {
    case 'income':
    case 'refund':
      return tx.accountId === accountId ? tx.amount : 0;
    case 'expense':
      return tx.accountId === accountId ? -tx.amount : 0;
    case 'adjustment':
      return tx.accountId === accountId ? tx.amount : 0; // signed
    case 'transfer': {
      let d = 0;
      if (tx.accountId === accountId) d -= tx.amount;
      if (tx.toAccountId === accountId) d += tx.amount;
      return d;
    }
  }
}

/**
 * Balance of every account as of a date (inclusive).
 * Asset accounts: positive = money you have. Liability accounts: positive = amount you owe.
 */
export function accountBalances(accounts: WithId<Account>[], txs: Transaction[], asOf?: ISODate): Map<string, Minor> {
  const delta = new Map<string, Minor>();
  const opened = new Map<string, ISODate>();
  for (const a of accounts) {
    delta.set(a.id, 0);
    if (a.openingDate) opened.set(a.id, a.openingDate);
  }
  for (const tx of txs) {
    if (asOf && tx.date > asOf) continue;
    const touched = tx.kind === 'transfer' && tx.toAccountId ? [tx.accountId, tx.toAccountId] : [tx.accountId];
    for (const id of touched) {
      if (!delta.has(id)) continue;
      // The opening balance already includes everything dated before its "as of" date
      // (for example older rows from an imported statement), so those must not be added again.
      const from = opened.get(id);
      if (from && tx.date < from) continue;
      delta.set(id, delta.get(id)! + assetDelta(tx, id));
    }
  }
  const out = new Map<string, Minor>();
  for (const a of accounts) {
    if (asOf && a.openingDate && a.openingDate > asOf) {
      out.set(a.id, 0);
      continue;
    }
    const d = delta.get(a.id) ?? 0;
    out.set(a.id, isLiability(a.kind) ? a.openingBalance - d : a.openingBalance + d);
  }
  return out;
}

export interface CashFlow {
  income: Minor;
  expenses: Minor; // net of refunds
  refunds: Minor;
  net: Minor;
  savingsRate: number | null; // net / income
  transferVolume: Minor; // shown separately, never counted as income/expense
}

export function cashFlow(txs: Transaction[], range: DateRange): CashFlow {
  let income = 0;
  let gross = 0;
  let refunds = 0;
  let transfers = 0;
  for (const tx of txs) {
    if (!inRange(tx.date, range)) continue;
    if (tx.kind === 'income') income += tx.amount;
    else if (tx.kind === 'expense') gross += tx.amount;
    else if (tx.kind === 'refund') refunds += tx.amount;
    else if (tx.kind === 'transfer') transfers += tx.amount;
  }
  const expenses = gross - refunds;
  const net = income - expenses;
  return { income, expenses, refunds, net, savingsRate: income > 0 ? net / income : null, transferVolume: transfers };
}

/** Category allocations of a transaction, honoring splits. */
export function txCategoryParts(tx: Transaction): { categoryId: string; amount: Minor }[] {
  if (tx.splits && tx.splits.length > 0) return tx.splits.map((s) => ({ categoryId: s.categoryId || 'uncategorized', amount: s.amount }));
  return [{ categoryId: tx.categoryId || 'uncategorized', amount: tx.amount }];
}

export function spendingByCategory(txs: Transaction[], range: DateRange): Map<string, Minor> {
  const out = new Map<string, Minor>();
  for (const tx of txs) {
    if (!inRange(tx.date, range)) continue;
    if (tx.kind !== 'expense' && tx.kind !== 'refund') continue;
    const sign = tx.kind === 'expense' ? 1 : -1;
    for (const part of txCategoryParts(tx)) out.set(part.categoryId, (out.get(part.categoryId) ?? 0) + sign * part.amount);
  }
  return out;
}

export function incomeByCategory(txs: Transaction[], range: DateRange): Map<string, Minor> {
  const out = new Map<string, Minor>();
  for (const tx of txs) {
    if (!inRange(tx.date, range) || tx.kind !== 'income') continue;
    for (const part of txCategoryParts(tx)) out.set(part.categoryId, (out.get(part.categoryId) ?? 0) + part.amount);
  }
  return out;
}

export interface MonthPoint {
  month: string;
  income: Minor;
  expenses: Minor;
  net: Minor;
}

export function monthlySeries(txs: Transaction[], start: ISODate, end: ISODate): MonthPoint[] {
  const months = monthsBetween(start, end);
  const map = new Map(months.map((m) => [m, { month: m, income: 0, expenses: 0, net: 0 }]));
  for (const tx of txs) {
    if (tx.date < start || tx.date > end) continue;
    const p = map.get(monthKey(tx.date));
    if (!p) continue;
    if (tx.kind === 'income') p.income += tx.amount;
    else if (tx.kind === 'expense') p.expenses += tx.amount;
    else if (tx.kind === 'refund') p.expenses -= tx.amount;
  }
  for (const p of map.values()) p.net = p.income - p.expenses;
  return [...map.values()];
}

export interface BudgetStatus {
  budgetId: string;
  categoryId: string;
  limit: Minor;
  carried: Minor;
  available: Minor; // limit + carried
  spent: Minor;
  remaining: Minor;
  ratio: number; // spent / available
  state: 'ok' | 'warning' | 'over';
}

/** Budget status for a month, with optional rollover of unused (or overspent) amounts from prior months (max 24). */
export function budgetStatus(budgets: WithId<Budget>[], txs: Transaction[], month: string): BudgetStatus[] {
  return budgets.map((b) => {
    let carried = 0;
    if (b.rollover) {
      const start = b.startMonth && b.startMonth < month ? b.startMonth : month;
      const prior = monthsBetween(`${start}-01`, `${month}-01`).filter((m) => m < month).slice(-24);
      for (const m of prior) {
        const spentPrior = spendingByCategory(txs, monthRange(m)).get(b.categoryId) ?? 0;
        carried += b.limit - spentPrior;
      }
    }
    const spent = spendingByCategory(txs, monthRange(month)).get(b.categoryId) ?? 0;
    const available = b.limit + carried;
    const remaining = available - spent;
    const ratio = available > 0 ? spent / available : spent > 0 ? Infinity : 0;
    return {
      budgetId: b.id,
      categoryId: b.categoryId,
      limit: b.limit,
      carried,
      available,
      spent,
      remaining,
      ratio,
      state: ratio > 1 ? 'over' : ratio >= 0.85 ? 'warning' : 'ok',
    };
  });
}

export function monthRange(month: string): DateRange {
  const { y, m } = parseISO(`${month}-01`);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { start: `${month}-01`, end: `${month}-${String(last).padStart(2, '0')}` };
}

export interface UpcomingItem {
  recurringId: string;
  name: string;
  date: ISODate;
  amount: Minor;
  kind: 'income' | 'expense';
  isSubscription: boolean;
  accountId?: string;
}

/** The next scheduled date that hasn't been posted yet. */
export function nextDue(r: Recurring): ISODate | null {
  if (!r.active) return null;
  const anchor = parseISO(r.startDate).d;
  let cur = r.startDate;
  let guard = 0;
  while (r.lastPostedDate && cur <= r.lastPostedDate && guard++ < 2000) cur = nextOccurrence(cur, r.cadence, anchor);
  if (r.endDate && cur > r.endDate) return null;
  return cur;
}

export function upcomingRecurring(recurring: WithId<Recurring>[], from: ISODate, days: number): UpcomingItem[] {
  const to = addDays(from, days);
  const out: UpcomingItem[] = [];
  for (const r of recurring) {
    const first = nextDue(r);
    if (!first) continue;
    // Include overdue unposted items (first < from) once.
    const dates = occurrences(first, r.cadence, first < from ? first : from, to, r.endDate);
    for (const d of dates) {
      out.push({ recurringId: r.id, name: r.name, date: d, amount: r.amount, kind: r.kind, isSubscription: !!r.isSubscription, accountId: r.accountId });
    }
  }
  return out.sort((a, b) => a.date.localeCompare(b.date));
}

export function monthlyRecurringTotals(recurring: Recurring[]): { income: Minor; expenses: Minor; subscriptions: Minor } {
  let income = 0;
  let expenses = 0;
  let subscriptions = 0;
  for (const r of recurring) {
    if (!r.active) continue;
    const monthly = Math.round(r.amount * monthlyFactor(r.cadence));
    if (r.kind === 'income') income += monthly;
    else {
      expenses += monthly;
      if (r.isSubscription) subscriptions += monthly;
    }
  }
  return { income, expenses, subscriptions };
}

export interface ForecastPoint {
  date: ISODate;
  balance: Minor;
  estimated: true;
}

/** Projects liquid cash forward using only scheduled recurring items. This is an estimate, not a prediction. */
export function forecastBalance(startBalance: Minor, recurring: WithId<Recurring>[], from: ISODate, days: number): ForecastPoint[] {
  const items = upcomingRecurring(recurring, addDays(from, 1), days - 1);
  const byDate = new Map<ISODate, Minor>();
  for (const it of items) byDate.set(it.date, (byDate.get(it.date) ?? 0) + (it.kind === 'income' ? it.amount : -it.amount));
  const out: ForecastPoint[] = [];
  let bal = startBalance;
  for (let i = 0; i <= days; i++) {
    const d = addDays(from, i);
    bal += byDate.get(d) ?? 0;
    out.push({ date: d, balance: bal, estimated: true });
  }
  return out;
}

export function normalizePayee(payee: string | undefined): string {
  return (payee ?? '')
    .toLowerCase()
    .replace(/[0-9#*]+/g, ' ')
    .replace(/\b(pos|debit|purchase|card|ach|online|payment|www|com)\b/g, ' ')
    .replace(/[^a-z]+/g, ' ')
    .trim()
    .slice(0, 40);
}

export function importHash(tx: Pick<Transaction, 'date' | 'amount' | 'payee' | 'kind' | 'accountId'>): string {
  return `${tx.accountId}|${tx.date}|${tx.kind}|${tx.amount}|${normalizePayee(tx.payee)}`;
}

/** Finds an existing transaction that is very likely the same real-world transaction. */
export function findDuplicate(candidate: Transaction, existing: Transaction[]): Transaction | null {
  const hash = importHash(candidate);
  const payee = normalizePayee(candidate.payee);
  for (const tx of existing) {
    if ((tx.importHash ?? importHash(tx)) === hash) return tx;
  }
  for (const tx of existing) {
    if (tx.accountId !== candidate.accountId || tx.amount !== candidate.amount || tx.kind !== candidate.kind) continue;
    if (Math.abs(Date.parse(tx.date) - Date.parse(candidate.date)) > 2 * 86400000) continue;
    const other = normalizePayee(tx.payee);
    if (!payee || !other || other.includes(payee) || payee.includes(other)) return tx;
  }
  return null;
}

export const DEFAULT_CATEGORIES: (Category & { id: string })[] = [
  { id: 'cat-salary', name: 'Salary & wages', kind: 'income', color: '#34D399', group: 'Income' },
  { id: 'cat-business-income', name: 'Business income', kind: 'income', color: '#60A5FA', group: 'Income' },
  { id: 'cat-roblox-income', name: 'Roblox DevEx', kind: 'income', color: '#A78BFA', group: 'Income' },
  { id: 'cat-other-income', name: 'Other income', kind: 'income', color: '#2DD4BF', group: 'Income' },
  { id: 'cat-housing', name: 'Housing', kind: 'expense', color: '#A78BFA', group: 'Essentials' },
  { id: 'cat-utilities', name: 'Utilities', kind: 'expense', color: '#60A5FA', group: 'Essentials' },
  { id: 'cat-groceries', name: 'Groceries', kind: 'expense', color: '#34D399', group: 'Essentials' },
  { id: 'cat-transport', name: 'Transport', kind: 'expense', color: '#FBBF24', group: 'Essentials' },
  { id: 'cat-insurance', name: 'Insurance', kind: 'expense', color: '#F472B6', group: 'Essentials' },
  { id: 'cat-dining', name: 'Dining out', kind: 'expense', color: '#FB923C', group: 'Lifestyle' },
  { id: 'cat-shopping', name: 'Shopping', kind: 'expense', color: '#F87171', group: 'Lifestyle' },
  { id: 'cat-entertainment', name: 'Entertainment', kind: 'expense', color: '#E879F9', group: 'Lifestyle' },
  { id: 'cat-subscriptions', name: 'Subscriptions', kind: 'expense', color: '#818CF8', group: 'Lifestyle' },
  { id: 'cat-tech', name: 'Tech & software', kind: 'expense', color: '#22D3EE', group: 'Growth' },
  { id: 'cat-education', name: 'Education', kind: 'expense', color: '#4ADE80', group: 'Growth' },
  { id: 'cat-health', name: 'Health', kind: 'expense', color: '#F87171', group: 'Essentials' },
  { id: 'cat-gifts', name: 'Gifts & giving', kind: 'expense', color: '#FDA4AF', group: 'Lifestyle' },
  { id: 'cat-fees', name: 'Fees & interest', kind: 'expense', color: '#94A3B8', group: 'Other' },
  { id: 'cat-other', name: 'Other', kind: 'expense', color: '#64748B', group: 'Other' },
];

export function cadenceToDays(c: Cadence): number {
  return { daily: 1, weekly: 7, biweekly: 14, monthly: 30, quarterly: 91, yearly: 365 }[c];
}

export interface CategoryRule {
  match: string;
  categoryId: string;
}

/** First rule whose text appears in the payee (case- and spacing-insensitive) wins. */
export function ruleCategory(payee: string | undefined, rules: CategoryRule[] | undefined): string | undefined {
  if (!payee || !rules?.length) return undefined;
  const p = payee.toLowerCase().replace(/\s+/g, ' ');
  for (const r of rules) {
    const m = r.match.trim().toLowerCase().replace(/\s+/g, ' ');
    if (m && p.includes(m)) return r.categoryId;
  }
  return undefined;
}

/** Uncategorized income/expense/refund transactions a rule set would categorize, with the category each gets. */
export function ruleMatches<T extends Transaction & { id: string }>(txs: T[], rules: CategoryRule[] | undefined, kindOf: (categoryId: string) => 'income' | 'expense' | undefined): { id: string; categoryId: string }[] {
  const out: { id: string; categoryId: string }[] = [];
  for (const t of txs) {
    if (t.categoryId || t.splits?.length || (t.kind !== 'income' && t.kind !== 'expense' && t.kind !== 'refund')) continue;
    const c = ruleCategory(t.payee, rules);
    if (!c) continue;
    // Only apply a category that fits the direction (refunds use expense categories).
    const want = t.kind === 'income' ? 'income' : 'expense';
    if (kindOf(c) === want) out.push({ id: t.id, categoryId: c });
  }
  return out;
}

export interface MerchantTotal {
  key: string;
  label: string;
  total: Minor;
  count: number;
}

/** Spending grouped by normalized payee in a range (expenses minus refunds from the same payee). */
export function topMerchants(txs: Transaction[], range: DateRange, limit = 8): MerchantTotal[] {
  const m = new Map<string, MerchantTotal>();
  for (const t of txs) {
    if ((t.kind !== 'expense' && t.kind !== 'refund') || !inRange(t.date, range)) continue;
    const key = normalizePayee(t.payee) || '(no payee)';
    const cur = m.get(key) ?? { key, label: (t.payee ?? '').trim() || 'No payee', total: 0, count: 0 };
    cur.total += t.kind === 'expense' ? t.amount : -t.amount;
    if (t.kind === 'expense') cur.count++;
    m.set(key, cur);
  }
  return [...m.values()].filter((x) => x.total > 0).sort((a, b) => b.total - a.total).slice(0, limit);
}

export interface TransferPair {
  outId: string;
  inId: string;
  fromAccountId: string;
  toAccountId: string;
  amount: Minor;
  date: ISODate;
}

/**
 * Likely moves between your own accounts that were recorded as an expense on one account and
 * income on another (same amount, within `days`). Each transaction is used at most once.
 */
export function findTransferPairs<T extends Transaction & { id: string }>(txs: T[], days = 3): TransferPair[] {
  const incomes = txs.filter((t) => t.kind === 'income').sort((a, b) => a.date.localeCompare(b.date));
  const used = new Set<string>();
  const out: TransferPair[] = [];
  const expenses = txs.filter((t) => t.kind === 'expense').sort((a, b) => a.date.localeCompare(b.date));
  for (const e of expenses) {
    const match = incomes.find(
      (i) => !used.has(i.id) && i.accountId !== e.accountId && i.amount === e.amount && Math.abs(Date.parse(i.date) - Date.parse(e.date)) <= days * 86400000,
    );
    if (!match) continue;
    used.add(match.id);
    out.push({ outId: e.id, inId: match.id, fromAccountId: e.accountId, toAccountId: match.accountId, amount: e.amount, date: e.date });
  }
  return out;
}
