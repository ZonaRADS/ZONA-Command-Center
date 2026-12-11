/**
 * Statement CSV import: column detection, direction (money in / money out) rules,
 * and grouping of past imports so a bad import can be reviewed, flipped or undone.
 *
 * Pure functions only; the Import tab renders and commits what these return.
 */
import { parseMoney } from '@/lib/money';
import { normalizeDate } from '@/lib/csv';
import type { Account, AccountKind, Transaction, WithId } from '@/data/types';
import { accountBalances, assetDelta, findDuplicate, importHash, isLiability } from './finance';

export type ImportCol = 'date' | 'description' | 'amount' | 'type' | 'debit' | 'credit' | 'category' | 'balance';
export type ColumnMap = Partial<Record<ImportCol, number>>;
/** How a single signed "amount" column encodes direction. */
export type AmountSign = 'neg_spend' | 'pos_spend';

export const IMPORT_COL_LABEL: Record<ImportCol, string> = {
  date: 'Date',
  description: 'Description / payee',
  amount: 'Amount',
  type: 'Debit/Credit type',
  debit: 'Debit / money out',
  credit: 'Credit / money in',
  category: 'Category (optional)',
  balance: 'Running balance (optional)',
};

const GUESS: [ImportCol, RegExp][] = [
  ['date', /^(transaction |trans\.? |posted |post |posting )?date$|^date/i],
  ['description', /description|payee|merchant|memo|name|details/i],
  ['type', /^(transaction |trans\.? )?type$|^(debit ?\/ ?credit|credit ?\/ ?debit|dr ?\/ ?cr|cr ?\/ ?dr)$|^(debit|credit) or (debit|credit)$/i],
  ['amount', /^amount$|^amount \(|^(transaction |trans\.? )amount/i],
  ['debit', /debit|withdrawal|money out|paid out/i],
  ['credit', /credit|deposit|money in|paid in/i],
  ['category', /^category$/i],
  ['balance', /^(running |ending |account )?balance$/i],
];

export interface DetectedFormat {
  /** Human name when a known bank layout is recognised. */
  name: string | null;
  map: ColumnMap;
}

const norm = (h: string) => h.trim().toLowerCase().replace(/\s+/g, ' ');

/** Maps columns from the header row, recognising known bank layouts exactly. */
export function detectFormat(headers: string[]): DetectedFormat {
  const h = headers.map(norm);
  const at = (name: string) => {
    const i = h.indexOf(name);
    return i >= 0 ? i : undefined;
  };
  // Capital One checking/savings (360): unsigned "Transaction Amount" + "Transaction Type" (Debit/Credit).
  if (at('transaction type') !== undefined && at('transaction amount') !== undefined && at('transaction date') !== undefined) {
    return { name: 'Capital One bank account', map: { date: at('transaction date'), description: at('transaction description') ?? at('description'), amount: at('transaction amount'), type: at('transaction type'), balance: at('balance') } };
  }
  // Capital One credit card: separate unsigned Debit (charges) and Credit (payments/refunds) columns.
  if (at('debit') !== undefined && at('credit') !== undefined && at('transaction date') !== undefined && at('card no.') !== undefined) {
    return { name: 'Capital One credit card', map: { date: at('transaction date'), description: at('description'), debit: at('debit'), credit: at('credit'), category: at('category') } };
  }
  const map: ColumnMap = {};
  const used = new Set<number>();
  for (const [col, re] of GUESS) {
    const i = h.findIndex((x, hi) => re.test(x) && !used.has(hi));
    if (i >= 0) {
      map[col] = i;
      used.add(i);
    }
  }
  if (map.amount !== undefined) {
    delete map.debit;
    delete map.credit;
  } else delete map.type;
  return { name: null, map };
}

/** Reads a debit/credit style type value. 'out' = money left the account (or card charge). */
export function classifyType(value: string): 'in' | 'out' | null {
  const v = value.trim().toLowerCase();
  if (!v) return null;
  if (/^(debit|dr|d|withdrawal|withdraw|purchase|sale|fee|charge|check|cheque|atm|pos)\b/.test(v)) return 'out';
  if (/^(credit|cr|c|deposit|refund|return|interest|dividend)\b/.test(v)) return 'in';
  return null;
}

const CARD_PAYMENT = /\b(payment|pymt|autopay|auto pay|thank you)\b/i;

export interface ImportOptions {
  map: ColumnMap;
  accountId: string;
  accountKind: AccountKind;
  /** Only used when direction comes from one signed amount column. */
  sign: AmountSign;
  /** Reverse every row's direction (escape hatch for unusual exports). */
  reverse: boolean;
  datePref: 'mdy' | 'dmy';
  /** Liability accounts: the account card payments are paid from (they become transfers). */
  paymentFromId?: string;
}

export interface ImportRow {
  idx: number;
  tx: Transaction | null;
  error?: string;
  duplicate: boolean;
  /** Card payment row that matches an expense already recorded on the paying account: convert it instead of adding. */
  convertId?: string;
  /** Card payment row with no paying account chosen: excluded by default. */
  unassignedPayment?: boolean;
}

/** Signed amount in minor units: positive = money in, negative = money out (asset terms). */
export function rowDirection(r: string[], o: Pick<ImportOptions, 'map' | 'sign' | 'reverse'>): { signed: number | null; error?: string } {
  const { map } = o;
  let signed: number | null = null;
  if (map.amount !== undefined) {
    const raw = (r[map.amount] ?? '').trim();
    const v = parseMoney(raw.replace(/[()]/g, (m) => (m === '(' ? '-' : '')));
    if (v === null) return { signed: null, error: 'Missing amount' };
    if (map.type !== undefined) {
      const dir = classifyType(r[map.type] ?? '');
      if (!dir) return { signed: null, error: `Unknown type “${(r[map.type] ?? '').trim().slice(0, 20)}”` };
      signed = dir === 'in' ? Math.abs(v) : -Math.abs(v);
    } else signed = o.sign === 'neg_spend' ? v : -v;
  } else {
    const debit = map.debit !== undefined ? parseMoney(r[map.debit] ?? '') : null;
    const credit = map.credit !== undefined ? parseMoney(r[map.credit] ?? '') : null;
    if (debit || credit) signed = (credit ? Math.abs(credit) : 0) - (debit ? Math.abs(debit) : 0);
  }
  if (signed === null || signed === 0) return { signed: null, error: 'Missing amount' };
  return { signed: o.reverse ? -signed : signed };
}

/** True when a signed amount column never goes negative, so it cannot encode direction on its own. */
export function amountIsUnsigned(body: string[][], map: ColumnMap): boolean {
  if (map.amount === undefined || map.type !== undefined) return false;
  let seen = 0;
  for (const r of body) {
    const raw = (r[map.amount] ?? '').trim();
    if (!raw) continue;
    const v = parseMoney(raw.replace(/[()]/g, (m) => (m === '(' ? '-' : '')));
    if (v === null) continue;
    if (v < 0) return false;
    seen++;
  }
  return seen > 0;
}

/** Builds preview rows. Nothing is written. */
export function buildImportRows(
  body: string[][],
  o: ImportOptions,
  ctx: { existing: WithId<Transaction>[]; categoryFor: (payee: string, csvCategory: string | undefined, kind: Transaction['kind']) => string | undefined; batchId: string },
): ImportRow[] {
  const { map } = o;
  if (map.date === undefined || (map.amount === undefined && map.debit === undefined && map.credit === undefined)) return [];
  const liability = isLiability(o.accountKind);
  const seen: Transaction[] = [];
  const converted = new Set<string>();
  return body.map((r, idx) => {
    const date = normalizeDate(r[map.date!] ?? '', o.datePref);
    if (!date) return { idx, tx: null, error: 'Unreadable date', duplicate: false };
    const { signed, error } = rowDirection(r, o);
    if (signed === null) return { idx, tx: null, error, duplicate: false };
    const payee = (map.description !== undefined ? (r[map.description] ?? '') : '').trim().slice(0, 140);
    const amount = Math.abs(signed);
    const base = { date, amount, accountId: o.accountId, payee, cleared: true, importBatch: ctx.batchId };

    // Money into a card/loan is a payment (transfer from your own account) or a refund, never income.
    if (liability && signed > 0 && CARD_PAYMENT.test(payee)) {
      if (!o.paymentFromId) {
        const tx = withHash({ ...base, kind: 'transfer', accountId: '', toAccountId: o.accountId });
        return { idx, tx, duplicate: false, unassignedPayment: true };
      }
      const tx = withHash({ ...base, kind: 'transfer', accountId: o.paymentFromId, toAccountId: o.accountId });
      const sameTransfer = [...ctx.existing, ...seen].some((t) => t.kind === 'transfer' && t.toAccountId === o.accountId && t.amount === amount && near(t.date, date, 3));
      if (sameTransfer) return { idx, tx, duplicate: true };
      const expense = ctx.existing.find((t) => t.kind === 'expense' && t.accountId === o.paymentFromId && t.amount === amount && near(t.date, date, 3) && !converted.has(t.id));
      if (expense) {
        converted.add(expense.id);
        seen.push(tx);
        return { idx, tx, duplicate: false, convertId: expense.id };
      }
      seen.push(tx);
      return { idx, tx, duplicate: false };
    }

    const kind: Transaction['kind'] = signed > 0 ? (liability ? 'refund' : 'income') : 'expense';
    const csvCat = map.category !== undefined ? (r[map.category] ?? '').trim() : undefined;
    const tx = withHash({ ...base, kind, categoryId: ctx.categoryFor(payee, csvCat, kind) });
    // A transfer already recorded from the card side covers this checking row.
    const coveredByTransfer =
      kind === 'expense' && ctx.existing.some((t) => t.kind === 'transfer' && t.accountId === o.accountId && t.amount === amount && near(t.date, date, 3));
    const duplicate = coveredByTransfer || !!findDuplicate(tx, ctx.existing) || !!findDuplicate(tx, seen);
    seen.push(tx);
    return { idx, tx, duplicate };
  });
}

function withHash(d: Record<string, unknown>): Transaction {
  const tx = Object.fromEntries(Object.entries(d).filter(([, v]) => v !== undefined)) as unknown as Transaction;
  tx.importHash = importHash(tx);
  return tx;
}

function near(a: string, b: string, days: number): boolean {
  return Math.abs(Date.parse(a) - Date.parse(b)) <= days * 86400000;
}

/**
 * The statement's closing balance from a running-balance column: the balance on the newest row.
 * Rows sharing the newest date are ordered as the file lists them (newest-first files put the
 * latest row first; oldest-first files put it last).
 */
export function statementBalance(body: string[][], map: ColumnMap, datePref: 'mdy' | 'dmy'): { date: string; balance: number } | null {
  if (map.balance === undefined || map.date === undefined) return null;
  const rows = body
    .map((r, i) => ({ i, date: normalizeDate(r[map.date!] ?? '', datePref), bal: parseMoney((r[map.balance!] ?? '').replace(/[()]/g, (m) => (m === '(' ? '-' : ''))) }))
    .filter((r): r is { i: number; date: string; bal: number } => !!r.date && r.bal !== null);
  if (!rows.length) return null;
  const newest = rows.reduce((m, r) => (r.date > m ? r.date : m), rows[0]!.date);
  // Banks usually export newest first; a file whose first row is older than its last is oldest first.
  const newestFirst = rows[0]!.date >= rows[rows.length - 1]!.date;
  const sameDay = rows.filter((r) => r.date === newest);
  const pick = newestFirst ? sameDay[0]! : sameDay[sameDay.length - 1]!;
  return { date: newest, balance: pick.bal };
}

/**
 * Adjustment that makes an asset account's balance match a statement's closing balance.
 * Dated on the statement date, or on the opening-balance date if that is later (so the adjustment
 * is not ignored); movements between the two dates are carried forward. Null when it already matches.
 */
export function statementAdjustment(account: WithId<Account>, txs: Transaction[], stmt: { date: string; balance: number }): Transaction | null {
  if (isLiability(account.kind)) return null;
  const date = stmt.date > account.openingDate ? stmt.date : account.openingDate;
  let target = stmt.balance;
  // Earlier adjustments are corrections, not money movements, so they are not carried forward.
  for (const t of txs) if (t.kind !== 'adjustment' && t.date > stmt.date && t.date <= date) target += assetDelta(t, account.id);
  const computed = accountBalances([account], txs, date).get(account.id) ?? 0;
  const diff = target - computed;
  if (diff === 0) return null;
  return { date, kind: 'adjustment', amount: diff, accountId: account.id, payee: 'Balance from imported statement', notes: `Statement balance ${(stmt.balance / 100).toFixed(2)} on ${stmt.date}` };
}

// ── Import history ──────────────────────────────────────────────────────────

export interface ImportBatch {
  id: string;
  accountId: string;
  /** Approximate time of import (ms). */
  at: number;
  /** Grouped by timing because the import predates batch tracking. */
  legacy: boolean;
  txIds: string[];
  income: number;
  expenses: number;
  incomeCount: number;
  expenseCount: number;
  first: string;
  last: string;
}

type Stamped = WithId<Transaction> & { _updatedAt?: number };

/**
 * Groups imported transactions into batches. Rows imported before batch ids existed are grouped
 * by write time (a whole import is written within seconds, to one account); only "cleared" rows,
 * which is how imports were saved, are considered.
 */
export function importBatches(txs: Stamped[], legacyWindowMs = 120_000): ImportBatch[] {
  const groups = new Map<string, Stamped[]>();
  const legacy: Stamped[] = [];
  for (const t of txs) {
    if (t.importBatch) {
      const g = groups.get(t.importBatch) ?? [];
      g.push(t);
      groups.set(t.importBatch, g);
    } else if (t.cleared && typeof t._updatedAt === 'number' && t.kind !== 'transfer') legacy.push(t);
  }
  const out: ImportBatch[] = [];
  for (const [id, list] of groups) out.push(summarize(id, list, false));

  // Legacy: bursts of writes close together in time. A CSV import touches one account, so bursts that
  // span several accounts (backup restore, demo data, sync catch-up) are not treated as imports.
  legacy.sort((a, b) => a._updatedAt! - b._updatedAt!);
  let cur: Stamped[] = [];
  const flush = () => {
    const accounts = new Set(cur.map((t) => t.accountId));
    // A handful of rows saved close together is normal manual entry, not an import.
    if (cur.length >= 5 && accounts.size === 1) out.push(summarize(`legacy-${cur[0]!.accountId}-${cur[0]!._updatedAt}`, cur, true));
    cur = [];
  };
  for (const t of legacy) {
    if (cur.length && t._updatedAt! - cur[cur.length - 1]!._updatedAt! > legacyWindowMs) flush();
    cur.push(t);
  }
  flush();
  return out.sort((a, b) => b.at - a.at);
}

function summarize(id: string, list: Stamped[], legacy: boolean): ImportBatch {
  let income = 0, expenses = 0, incomeCount = 0, expenseCount = 0;
  const dates = list.map((t) => t.date).sort();
  for (const t of list) {
    if (t.kind === 'income' || t.kind === 'refund') {
      income += t.amount;
      incomeCount++;
    } else if (t.kind === 'expense') {
      expenses += t.amount;
      expenseCount++;
    }
  }
  return {
    id,
    accountId: list.find((t) => t.kind !== 'transfer')?.accountId ?? list[0]!.toAccountId ?? list[0]!.accountId,
    at: Math.max(...list.map((t) => t._updatedAt ?? 0)),
    legacy,
    txIds: list.map((t) => t.id),
    income,
    expenses,
    incomeCount,
    expenseCount,
    first: dates[0]!,
    last: dates[dates.length - 1]!,
  };
}

/** Swaps money in ↔ money out for one transaction (income/refund ↔ expense). Transfers are left alone. */
export function flipDirection(t: Transaction, accountKind: AccountKind, categoryKind: (id: string) => 'income' | 'expense' | undefined = () => undefined): Transaction {
  if (t.kind === 'transfer' || t.kind === 'adjustment') return t;
  const kind: Transaction['kind'] = t.kind === 'expense' ? (isLiability(accountKind) ? 'refund' : 'income') : 'expense';
  const next: Transaction = { ...t, kind };
  // Categories are kind-specific; keep one only if it fits the new direction (refunds use expense categories).
  const wanted = kind === 'income' ? 'income' : 'expense';
  if (next.categoryId && categoryKind(next.categoryId) !== wanted) delete next.categoryId;
  next.importHash = importHash(next);
  return next;
}

