import { describe, expect, it } from 'vitest';
import type { Account, Budget, Transaction, WithId } from '@/data/types';
import { accountBalances, budgetStatus, cashFlow, findDuplicate, spendingByCategory } from '@/domain/finance';
import { computeNetWorth } from '@/domain/wealth';

const acct = (id: string, kind: Account['kind'], openingBalance = 0): WithId<Account> => ({ id, name: id, kind, openingBalance, openingDate: '2026-01-01', includeInNetWorth: true });
const tx = (t: Partial<Transaction> & Pick<Transaction, 'kind' | 'amount' | 'accountId'>): Transaction => ({ date: '2026-12-05', ...t });

describe('cash flow', () => {
  const txs = [
    tx({ kind: 'income', amount: 300000, accountId: 'chk', categoryId: 'cat-salary' }),
    tx({ kind: 'expense', amount: 12000, accountId: 'chk', categoryId: 'cat-groceries' }),
    tx({ kind: 'refund', amount: 2000, accountId: 'chk', categoryId: 'cat-groceries' }),
    tx({ kind: 'transfer', amount: 50000, accountId: 'chk', toAccountId: 'sav' }),
  ];
  it('never counts transfers between own accounts as income or spending', () => {
    const cf = cashFlow(txs, { start: '2026-12-01', end: '2026-12-31' });
    expect(cf.income).toBe(300000);
    expect(cf.expenses).toBe(10000); // refund nets against spending
    expect(cf.transferVolume).toBe(50000);
    expect(cf.net).toBe(290000);
  });
  it('nets refunds per category', () => {
    expect(spendingByCategory(txs, { start: '2026-12-01', end: '2026-12-31' }).get('cat-groceries')).toBe(10000);
  });
});

describe('account balances and net worth', () => {
  const accounts = [acct('chk', 'checking', 100000), acct('sav', 'savings', 0), acct('cc', 'credit_card', 20000)];
  const txs = [
    tx({ kind: 'transfer', amount: 50000, accountId: 'chk', toAccountId: 'sav' }),
    tx({ kind: 'expense', amount: 5000, accountId: 'cc' }), // card purchase increases debt
    tx({ kind: 'transfer', amount: 10000, accountId: 'chk', toAccountId: 'cc' }), // card payment reduces debt
  ];
  it('treats liabilities as positive amounts owed', () => {
    const b = accountBalances(accounts, txs);
    expect(b.get('chk')).toBe(40000);
    expect(b.get('sav')).toBe(50000);
    expect(b.get('cc')).toBe(15000);
  });
  it('net worth is unchanged by transfers', () => {
    const before = computeNetWorth({ accounts, transactions: [], assets: [], holdings: [], investmentTx: [] }).netWorth;
    const onlyTransfer = computeNetWorth({ accounts, transactions: [txs[0]!], assets: [], holdings: [], investmentTx: [] }).netWorth;
    expect(onlyTransfer).toBe(before);
    expect(before).toBe(100000 - 20000);
  });
  it('respects as-of dates', () => {
    const b = accountBalances(accounts, [tx({ kind: 'income', amount: 1000, accountId: 'chk', date: '2026-12-20' })], '2026-12-10');
    expect(b.get('chk')).toBe(100000);
  });
});

describe('budgets', () => {
  const b: WithId<Budget> = { id: 'b1', categoryId: 'cat-dining', limit: 20000, rollover: true, startMonth: '2026-11' } as WithId<Budget>;
  it('rolls unused budget forward and flags overspending', () => {
    const txs = [tx({ kind: 'expense', amount: 5000, accountId: 'chk', categoryId: 'cat-dining', date: '2026-11-10' }), tx({ kind: 'expense', amount: 30000, accountId: 'chk', categoryId: 'cat-dining', date: '2026-12-03' })];
    const [s] = budgetStatus([b], txs, '2026-12');
    expect(s!.carried).toBe(15000);
    expect(s!.available).toBe(35000);
    expect(s!.state).toBe('warning');
  });
});

describe('import duplicate detection', () => {
  const existing = [tx({ kind: 'expense', amount: 1299, accountId: 'chk', payee: 'NETFLIX.COM 866-579', date: '2026-12-02' })];
  it('matches the same transaction with noisy payee text and a nearby date', () => {
    expect(findDuplicate(tx({ kind: 'expense', amount: 1299, accountId: 'chk', payee: 'Netflix', date: '2026-12-03' }), existing)).not.toBeNull();
  });
  it('does not match a different amount', () => {
    expect(findDuplicate(tx({ kind: 'expense', amount: 1599, accountId: 'chk', payee: 'Netflix', date: '2026-12-02' }), existing)).toBeNull();
  });
});

describe('opening balance date', () => {
  it('does not add transactions dated before the opening balance date again', () => {
    const a = { ...acct('chk', 'checking', 48569), openingDate: '2026-12-11' };
    const txs = [tx({ kind: 'income', amount: 9531, accountId: 'chk', date: '2026-12-01' }), tx({ kind: 'expense', amount: 100, accountId: 'chk', date: '2026-12-11' })];
    expect(accountBalances([a], txs).get('chk')).toBe(48469);
  });
});

describe('category rules', () => {
  it('matches payee text case-insensitively, first rule wins', async () => {
    const { ruleCategory } = await import('@/domain/finance');
    const rules = [{ match: 'starbucks', categoryId: 'dining' }, { match: 'STAR', categoryId: 'other' }];
    expect(ruleCategory('STARBUCKS #1234 SEATTLE', rules)).toBe('dining');
    expect(ruleCategory('Star Market', rules)).toBe('other');
    expect(ruleCategory('Shell', rules)).toBeUndefined();
  });

  it('only categorizes uncategorized rows whose direction fits the category', async () => {
    const { ruleMatches } = await import('@/domain/finance');
    const kinds: Record<string, 'income' | 'expense'> = { dining: 'expense', pay: 'income' };
    const txs = [
      { id: 'a', date: '2026-12-01', kind: 'expense', amount: 500, accountId: 'chk', payee: 'STARBUCKS' },
      { id: 'b', date: '2026-12-01', kind: 'expense', amount: 500, accountId: 'chk', payee: 'STARBUCKS', categoryId: 'x' },
      { id: 'c', date: '2026-12-01', kind: 'income', amount: 500, accountId: 'chk', payee: 'STARBUCKS refund?' },
      { id: 'd', date: '2026-12-01', kind: 'transfer', amount: 500, accountId: 'chk', payee: 'STARBUCKS' },
    ] as (Transaction & { id: string })[];
    expect(ruleMatches(txs, [{ match: 'starbucks', categoryId: 'dining' }], (id) => kinds[id])).toEqual([{ id: 'a', categoryId: 'dining' }]);
  });
});

describe('top merchants', () => {
  it('groups spending by normalized payee, nets refunds and ignores income/transfers', async () => {
    const { topMerchants } = await import('@/domain/finance');
    const range = { start: '2026-12-01', end: '2026-12-31' };
    const txs = [
      tx({ kind: 'expense', amount: 500, accountId: 'c', payee: 'STARBUCKS #123', date: '2026-12-02' }),
      tx({ kind: 'expense', amount: 700, accountId: 'c', payee: 'Starbucks #456', date: '2026-12-03' }),
      tx({ kind: 'refund', amount: 200, accountId: 'c', payee: 'STARBUCKS', date: '2026-12-04' }),
      tx({ kind: 'expense', amount: 3000, accountId: 'c', payee: 'Rent', date: '2026-12-01' }),
      tx({ kind: 'income', amount: 9000, accountId: 'c', payee: 'Payroll', date: '2026-12-01' }),
      tx({ kind: 'expense', amount: 999, accountId: 'c', payee: 'Old', date: '2026-11-30' }),
    ];
    const top = topMerchants(txs, range);
    expect(top.map((m) => [m.key, m.total, m.count])).toEqual([
      ['rent', 3000, 1],
      ['starbucks', 1000, 2],
    ]);
  });
});

describe('transfer pairs', () => {
  it('pairs an expense and an income of the same amount on different accounts within 3 days', async () => {
    const { findTransferPairs } = await import('@/domain/finance');
    const txs = [
      { id: 'e1', ...tx({ kind: 'expense', amount: 20000, accountId: 'chk', date: '2026-12-01' }) },
      { id: 'i1', ...tx({ kind: 'income', amount: 20000, accountId: 'sav', date: '2026-12-02' }) },
      { id: 'e2', ...tx({ kind: 'expense', amount: 20000, accountId: 'chk', date: '2026-12-20' }) }, // no partner
      { id: 'i2', ...tx({ kind: 'income', amount: 5000, accountId: 'chk', date: '2026-12-02' }) }, // same account
      { id: 'e3', ...tx({ kind: 'expense', amount: 5000, accountId: 'chk', date: '2026-12-02' }) },
    ];
    expect(findTransferPairs(txs)).toEqual([{ outId: 'e1', inId: 'i1', fromAccountId: 'chk', toAccountId: 'sav', amount: 20000, date: '2026-12-01' }]);
  });
});
