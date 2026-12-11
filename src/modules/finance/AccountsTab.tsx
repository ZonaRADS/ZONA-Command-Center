import { useMemo, useState } from 'react';
import { Archive, CheckCheck, CreditCard, Landmark, MoreHorizontal, Pencil, Plus, Wallet } from 'lucide-react';
import { formatDate, today } from '@/lib/dates';
import { formatPercent } from '@/lib/money';
import { store, useCollection } from '@/data/store';
import type { Account, Transaction, WithId } from '@/data/types';
import { ACCOUNT_KIND_LABELS, accountBalances, assetDelta, isLiability } from '@/domain/finance';
import { RecordDialog } from '@/components/crud/fields';
import { Badge, Button, EmptyState, IconButton, Kpi, Money, Progress, Switch } from '@/components/ui/primitives';
import { Dialog, Drawer, Menu, toast } from '@/components/ui/overlay';
import { Field, MoneyInput, Input } from '@/components/ui/form';
import { accountFields } from '@/modules/schemas';
import { TransactionsTab } from './TransactionsTab';

export function AccountsTab() {
  const accounts = useCollection<Account>('accounts');
  const txs = useCollection<Transaction>('transactions');
  const balances = useMemo(() => accountBalances(accounts, txs), [accounts, txs]);
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [viewing, setViewing] = useState<WithId<Account> | null>(null);
  const [reconciling, setReconciling] = useState<WithId<Account> | null>(null);
  const [showArchived, setShowArchived] = useState(false);

  const visible = accounts.filter((a) => showArchived || !a.archived);
  const assetsTotal = accounts.filter((a) => !a.archived && a.includeInNetWorth && !isLiability(a.kind)).reduce((s, a) => s + (balances.get(a.id) ?? 0), 0);
  const debtTotal = accounts.filter((a) => !a.archived && a.includeInNetWorth && isLiability(a.kind)).reduce((s, a) => s + (balances.get(a.id) ?? 0), 0);
  const cards = accounts.filter((a) => !a.archived && a.kind === 'credit_card' && a.creditLimit);
  const cardLimit = cards.reduce((s, a) => s + (a.creditLimit ?? 0), 0);
  const cardUsed = cards.reduce((s, a) => s + Math.max(0, balances.get(a.id) ?? 0), 0);

  const groups: { title: string; items: WithId<Account>[] }[] = [
    { title: 'Cash & banking', items: visible.filter((a) => ['checking', 'savings', 'cash'].includes(a.kind)) },
    { title: 'Investments & retirement', items: visible.filter((a) => ['investment', 'retirement', 'crypto', 'other_asset'].includes(a.kind)) },
    { title: 'Credit & loans', items: visible.filter((a) => isLiability(a.kind)) },
  ].filter((g) => g.items.length);

  return (
    <div className="flex flex-col gap-4">
      {accounts.length ? (
        <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
          <Kpi icon={Wallet} tone="pos" label="Account assets" value={<Money value={assetsTotal} noCents />} hint="Included in net worth" />
          <Kpi icon={Landmark} tone="neg" label="Owed on cards & loans" value={<Money value={debtTotal} noCents />} hint="Included in net worth" />
          <Kpi icon={CreditCard} tone={cardLimit && cardUsed / cardLimit > 0.3 ? 'warn' : 'info'} label="Credit utilization" value={cardLimit ? formatPercent(cardUsed / cardLimit, 0) : '—'} hint={cardLimit ? 'Across cards with a limit' : 'Add a credit limit to cards'} className="col-span-2 xl:col-span-1" />
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <Switch checked={showArchived} onChange={setShowArchived} label="Show archived" />
        <Button variant="primary" icon={Plus} onClick={() => setEditing(null)}>
          Add account
        </Button>
      </div>

      {accounts.length === 0 ? (
        <EmptyState icon={Landmark} title="No accounts yet" body="Add each bank account, card, loan or investment account with its balance on a specific date. Balances update from the transactions you record." action={<Button variant="primary" icon={Plus} onClick={() => setEditing(null)}>Add account</Button>} />
      ) : (
        groups.map((g) => (
          <section key={g.title}>
            <h3 className="eyebrow mb-2">{g.title}</h3>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {g.items.map((a) => {
                const bal = balances.get(a.id) ?? 0;
                const util = a.kind === 'credit_card' && a.creditLimit ? Math.max(0, bal) / a.creditLimit : null;
                return (
                  <div key={a.id} className="panel group relative flex flex-col gap-3 p-4">
                    <button type="button" className="absolute inset-0 rounded-[14px]" aria-label={`Open ${a.name}`} onClick={() => setViewing(a)} />
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2.5">
                        <span className="h-8 w-1.5 shrink-0 rounded-full" style={{ background: a.color || 'var(--z-accent)' }} />
                        <div className="min-w-0">
                          <div className="truncate text-[14px] font-semibold">{a.name}</div>
                          <div className="truncate text-xs text-faint">
                            {ACCOUNT_KIND_LABELS[a.kind]}
                            {a.institution ? ` · ${a.institution}` : ''}
                          </div>
                        </div>
                      </div>
                      <div className="relative z-[1]">
                        <Menu
                          trigger={(p) => <IconButton {...p} size="xs" icon={MoreHorizontal} label={`${a.name} actions`} />}
                          items={[
                            { label: 'Edit', icon: Pencil, onSelect: () => setEditing(a.id) },
                            { label: 'Reconcile balance', icon: CheckCheck, onSelect: () => setReconciling(a) },
                            { label: a.archived ? 'Unarchive' : 'Archive', icon: Archive, onSelect: () => store.update<Account>('accounts', a.id, { archived: !a.archived }) },
                          ]}
                        />
                      </div>
                    </div>
                    <div>
                      <div className="text-[11.5px] text-faint">{isLiability(a.kind) ? 'Owed' : 'Balance'}</div>
                      <Money value={bal} className="text-[22px] font-semibold tracking-tight" />
                    </div>
                    {util !== null ? <Progress value={util} tone="auto" label={`${formatPercent(util, 0)} of ${a.creditLimit ? (a.creditLimit / 100).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 }) : ''} limit`} /> : null}
                    <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-faint">
                      {a.archived ? <Badge>Archived</Badge> : null}
                      {!a.includeInNetWorth ? <Badge>Excluded from net worth</Badge> : null}
                      {a.reconciledAt ? <span>Reconciled {formatDate(a.reconciledAt, 'short')}</span> : <span>Not reconciled</span>}
                      {a.interestRate ? <span>· {a.interestRate}% APR</span> : null}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}

      <RecordDialog open={editing !== undefined} onClose={() => setEditing(undefined)} collection="accounts" fields={accountFields} title="Account" recordId={editing} />
      <Drawer open={!!viewing} onClose={() => setViewing(null)} title={viewing?.name ?? ''}>
        {viewing ? <TransactionsTab accountId={viewing.id} /> : null}
      </Drawer>
      <ReconcileDialog account={reconciling} txs={txs} onClose={() => setReconciling(null)} />
    </div>
  );
}

/**
 * Reconciliation: the owner enters the balance shown on their statement. If it differs from
 * the computed balance, an explicit "adjustment" transaction is created (never hidden).
 */
function ReconcileDialog({ account, txs, onClose }: { account: WithId<Account> | null; txs: WithId<Transaction>[]; onClose: () => void }) {
  const [statement, setStatement] = useState<number | null>(null);
  const [date, setDate] = useState(today());
  const breakdown = useMemo(() => (account ? balanceBreakdown(account, txs, date) : null), [account, txs, date]);
  if (!account || !breakdown) return null;
  const liability = isLiability(account.kind);
  // Compare against the balance as of the statement date, not today's.
  const balance = breakdown.balance;
  const diff = statement === null ? 0 : statement - balance;
  const save = () => {
    if (statement === null) return;
    store.batch(() => {
      if (diff !== 0) {
        // For liabilities, owing more means the account's asset value goes down.
        store.create<Transaction>('transactions', { date, kind: 'adjustment', amount: liability ? -diff : diff, accountId: account.id, payee: 'Reconciliation adjustment', notes: `Statement balance ${(statement / 100).toFixed(2)}` });
      }
      store.update<Account>('accounts', account.id, { reconciledBalance: statement, reconciledAt: date });
    });
    toast(diff === 0 ? 'Balance matches — reconciled' : 'Reconciled with an adjustment', { tone: 'success' });
    setStatement(null);
    onClose();
  };
  return (
    <Dialog
      open
      onClose={onClose}
      title={`Reconcile ${account.name}`}
      size="sm"
      footer={
        <>
          <Button onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={statement === null} onClick={save}>
            Reconcile
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <div className="rounded-lg bg-raised p-3 text-[12.5px] ring-1 ring-line">
          <div className="mb-1.5 font-medium text-fg">How ZONA gets {liability ? 'the amount owed' : 'this balance'} on {formatDate(date, 'short')}</div>
          <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-muted">
            <dt>Opening balance ({formatDate(account.openingDate, 'short')})</dt>
            <dd className="text-right">
              <Money value={account.openingBalance} />
            </dd>
            <dt>Money in since then ({breakdown.inCount})</dt>
            <dd className="text-right">
              <Money value={breakdown.moneyIn} />
            </dd>
            <dt>Money out since then ({breakdown.outCount})</dt>
            <dd className="text-right">
              <Money value={-breakdown.moneyOut} sign />
            </dd>
            <dt className="font-medium text-fg">{liability ? 'Amount owed' : 'Balance'}</dt>
            <dd className="text-right font-semibold text-fg">
              <Money value={balance} />
            </dd>
          </dl>
          {breakdown.beforeOpening ? (
            <p className="mt-2 text-faint">
              {breakdown.beforeOpening} transactions are dated before the opening balance date, so they’re already part of the opening balance and don’t change it.
            </p>
          ) : null}
        </div>
        <Field label={liability ? 'Statement amount owed' : 'Statement balance'}>
          <MoneyInput value={statement} onChange={setStatement} allowNegative />
        </Field>
        <Field label="Statement date">
          <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </Field>
        {statement !== null && diff !== 0 ? (
          <p className="rounded-lg bg-warn-soft px-3 py-2 text-[12.5px] text-warn">
            Difference of <Money value={diff} sign /> will be recorded as a visible balance adjustment.
          </p>
        ) : null}
      </div>
    </Dialog>
  );
}

/** Opening balance plus each direction of movement up to a date, in the account's own terms. */
export function balanceBreakdown(account: WithId<Account>, txs: Transaction[], asOf: string) {
  let moneyIn = 0, moneyOut = 0, inCount = 0, outCount = 0, beforeOpening = 0;
  for (const t of txs) {
    if (t.date > asOf || (t.accountId !== account.id && t.toAccountId !== account.id)) continue;
    if (t.date < account.openingDate) {
      beforeOpening++;
      continue;
    }
    const d = assetDelta(t, account.id);
    if (d > 0) {
      moneyIn += d;
      inCount++;
    } else if (d < 0) {
      moneyOut -= d;
      outCount++;
    }
  }
  const balance = accountBalances([account], txs, asOf).get(account.id) ?? 0;
  return { balance, moneyIn, moneyOut, inCount, outCount, beforeOpening };
}
