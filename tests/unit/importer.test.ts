import { describe, expect, it } from 'vitest';
import { parseCsv } from '@/lib/csv';
import type { Account, Transaction, WithId } from '@/data/types';
import { accountBalances } from '@/domain/finance';
import { amountIsUnsigned, buildImportRows, classifyType, detectFormat, flipDirection, importBatches, statementAdjustment, statementBalance, type ImportOptions } from '@/domain/importer';

// Header layouts as Capital One exports them; values are made up.
const BANK = `Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance
1234,Payroll ACME INC,12/01/26,Credit,2500.00,3100.00
1234,Grocery Store,12/02/26,Debit,82.45,3017.55
1234,Coffee Shop,12/03/26,Debit,5.25,3012.30
1234,Interest Paid,12/04/26,Credit,0.42,3012.72`;

const CARD = `Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit
2026-12-01,2026-12-02,1111,RESTAURANT,Dining,45.10,
2026-12-03,2026-12-04,1111,CAPITAL ONE AUTOPAY PYMT,Payment/Credit,,300.00
2026-12-05,2026-12-06,1111,STORE REFUND,Merchandise,,19.99
2026-12-06,2026-12-07,1111,GAS STATION,Gas/Automotive,38.00,`;

const ctx = (existing: WithId<Transaction>[] = []) => ({ existing, batchId: 'imp-test', categoryFor: () => undefined });
const opts = (o: Partial<ImportOptions>): ImportOptions => ({ map: {}, accountId: 'chk', accountKind: 'checking', sign: 'neg_spend', reverse: false, datePref: 'mdy', ...o });

describe('CSV import direction', () => {
  it('recognises the Capital One bank layout and reads direction from Transaction Type', () => {
    const t = parseCsv(BANK);
    const f = detectFormat(t[0]!);
    expect(f.name).toBe('Capital One bank account');
    const rows = buildImportRows(t.slice(1), opts({ map: f.map }), ctx());
    expect(rows.map((r) => [r.tx?.kind, r.tx?.amount])).toEqual([
      ['income', 250000],
      ['expense', 8245],
      ['expense', 525],
      ['income', 42],
    ]);
    expect(rows.every((r) => r.tx?.importBatch === 'imp-test')).toBe(true);
  });

  it('regression: unsigned amounts without a type column are flagged, not silently all income', () => {
    const t = parseCsv(BANK);
    const map = { ...detectFormat(t[0]!).map };
    delete map.type;
    expect(amountIsUnsigned(t.slice(1), map)).toBe(true);
    expect(amountIsUnsigned(t.slice(1), detectFormat(t[0]!).map)).toBe(false);
  });

  it('recognises the Capital One card layout: charges are spending, refunds are refunds, payments are transfers', () => {
    const t = parseCsv(CARD);
    const f = detectFormat(t[0]!);
    expect(f.name).toBe('Capital One credit card');
    const rows = buildImportRows(t.slice(1), opts({ map: f.map, accountId: 'card', accountKind: 'credit_card', datePref: 'mdy', paymentFromId: 'chk' }), ctx());
    expect(rows.map((r) => r.tx?.kind)).toEqual(['expense', 'transfer', 'refund', 'expense']);
    expect(rows[1]!.tx).toMatchObject({ accountId: 'chk', toAccountId: 'card', amount: 30000 });
    // Nothing on a card is ever income.
    expect(rows.some((r) => r.tx?.kind === 'income')).toBe(false);
  });

  it('skips card payments until the paying account is chosen', () => {
    const t = parseCsv(CARD);
    const rows = buildImportRows(t.slice(1), opts({ map: detectFormat(t[0]!).map, accountId: 'card', accountKind: 'credit_card' }), ctx());
    expect(rows[1]!.unassignedPayment).toBe(true);
  });

  it('turns an already-recorded checking expense into the card payment transfer instead of double counting', () => {
    const t = parseCsv(CARD);
    const prior = { id: 'x1', date: '2026-12-02', kind: 'expense', amount: 30000, accountId: 'chk', payee: 'CAPITAL ONE MOBILE PMT' } as WithId<Transaction>;
    const rows = buildImportRows(t.slice(1), opts({ map: detectFormat(t[0]!).map, accountId: 'card', accountKind: 'credit_card', paymentFromId: 'chk' }), ctx([prior]));
    expect(rows[1]!.convertId).toBe('x1');
  });

  it('marks a checking payment row as duplicate when the card import already recorded the transfer', () => {
    const t = parseCsv(BANK.replace('Coffee Shop,12/03/26,Debit,5.25', 'CAPITAL ONE PMT,12/03/26,Debit,300.00'));
    const transfer = { id: 't1', date: '2026-12-03', kind: 'transfer', amount: 30000, accountId: 'chk', toAccountId: 'card' } as WithId<Transaction>;
    const rows = buildImportRows(t.slice(1), opts({ map: detectFormat(t[0]!).map }), ctx([transfer]));
    expect(rows[2]!.duplicate).toBe(true);
  });

  it('honours the sign option and Reverse all for signed amounts', () => {
    const csv = parseCsv('Date,Description,Amount\n12/01/2026,Shop,-10.00\n12/02/2026,Pay,100.00');
    const map = detectFormat(csv[0]!).map;
    const kinds = (o: Partial<ImportOptions>) => buildImportRows(csv.slice(1), opts({ map, ...o }), ctx()).map((r) => r.tx?.kind);
    expect(kinds({})).toEqual(['expense', 'income']);
    expect(kinds({ sign: 'pos_spend' })).toEqual(['income', 'expense']);
    expect(kinds({ reverse: true })).toEqual(['income', 'expense']);
  });

  it('classifies type values and rejects unknown ones', () => {
    expect(classifyType('Debit')).toBe('out');
    expect(classifyType('CR')).toBe('in');
    expect(classifyType('Deposit')).toBe('in');
    expect(classifyType('???')).toBeNull();
    const csv = parseCsv('Date,Description,Amount,Type\n12/01/2026,Shop,10.00,Mystery');
    const rows = buildImportRows(csv.slice(1), opts({ map: detectFormat(csv[0]!).map }), ctx());
    expect(rows[0]!.error).toMatch(/Unknown type/);
  });
});

describe('import history', () => {
  const tx = (id: string, at: number, extra: Partial<Transaction> = {}) =>
    ({ id, _updatedAt: at, date: '2026-12-01', kind: 'income', amount: 100, accountId: 'chk', cleared: true, ...extra }) as WithId<Transaction> & { _updatedAt: number };

  it('groups by batch id, and legacy rows by account and write time', () => {
    const t0 = 1_800_000_000_000;
    const list = [
      ...[1, 2, 3, 4, 5, 6].map((i) => tx(`l${i}`, t0 + i * 10)), // legacy import burst
      tx('m1', t0 + 10 * 60_000), // later manual entry
      tx('b1', t0, { importBatch: 'imp-a' }),
      tx('b2', t0, { importBatch: 'imp-a', kind: 'expense' }),
    ];
    const batches = importBatches(list);
    expect(batches).toHaveLength(2);
    const legacy = batches.find((b) => b.legacy)!;
    expect(legacy.txIds.sort()).toEqual(['l1', 'l2', 'l3', 'l4', 'l5', 'l6']);
    const tracked = batches.find((b) => !b.legacy)!;
    expect(tracked).toMatchObject({ incomeCount: 1, expenseCount: 1 });
  });

  it('does not mistake a multi-account burst (restore, demo data) for an import', () => {
    const t0 = 1_800_000_000_000;
    const list = [...[1, 2, 3, 4, 5, 6].map((i) => tx(`a${i}`, t0 + i)), ...[1, 2, 3].map((i) => tx(`c${i}`, t0 + 10 + i, { accountId: 'card' }))];
    expect(importBatches(list)).toEqual([]);
  });

  it('flips direction and keeps only categories that fit', () => {
    const t = { date: '2026-12-01', kind: 'income', amount: 500, accountId: 'chk', categoryId: 'food' } as Transaction;
    const kinds: Record<string, 'income' | 'expense'> = { food: 'expense', pay: 'income' };
    expect(flipDirection(t, 'checking', (id) => kinds[id])).toMatchObject({ kind: 'expense', categoryId: 'food' });
    expect(flipDirection({ ...t, categoryId: 'pay' }, 'checking', (id) => kinds[id]).categoryId).toBeUndefined();
    expect(flipDirection({ ...t, kind: 'expense' }, 'credit_card').kind).toBe('refund');
    expect(flipDirection({ ...t, kind: 'transfer' }, 'checking').kind).toBe('transfer');
  });
});

describe('statement balance', () => {
  it('reads the closing balance from the newest row of a newest-first export', () => {
    const t = parseCsv(BANK.split('\n').slice(0, 1).concat(BANK.split('\n').slice(1).reverse()).join('\n'));
    const f = detectFormat(t[0]!);
    expect(f.map.balance).toBe(5);
    expect(statementBalance(t.slice(1), f.map, 'mdy')).toEqual({ date: '2026-12-04', balance: 301272 });
  });

  it('reads the last row of an oldest-first export', () => {
    const t = parseCsv(BANK);
    expect(statementBalance(t.slice(1), detectFormat(t[0]!).map, 'mdy')).toEqual({ date: '2026-12-04', balance: 301272 });
  });

  it('creates the adjustment that makes the balance match, carrying later movements forward', () => {
    const acct = { id: 'chk', name: 'Checking', kind: 'checking', openingBalance: 48569, openingDate: '2026-12-11', includeInNetWorth: true } as WithId<Account>;
    const txs = [
      { date: '2026-12-04', kind: 'income', amount: 250000, accountId: 'chk' }, // before opening: ignored by balances
      { date: '2026-12-11', kind: 'expense', amount: 1000, accountId: 'chk' },
    ] as Transaction[];
    // Statement says 500.00 on Dec 4; one 10.00 expense since → 490.00 expected on Dec 11.
    const adj = statementAdjustment(acct, txs, { date: '2026-12-04', balance: 50000 })!;
    expect(adj).toMatchObject({ kind: 'adjustment', date: '2026-12-11', accountId: 'chk' });
    expect(accountBalances([acct], [...txs, adj]).get('chk')).toBe(49000);
    expect(statementAdjustment(acct, [...txs, adj], { date: '2026-12-04', balance: 50000 })).toBeNull();
  });
});
