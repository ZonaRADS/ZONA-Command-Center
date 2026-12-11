import { useMemo } from 'react';
import { ArrowLeftRight, Receipt } from 'lucide-react';
import { formatDate } from '@/lib/dates';
import { useCollection } from '@/data/store';
import type { Account, Transaction, WithId } from '@/data/types';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { Badge, Dot, Money } from '@/components/ui/primitives';
import { transactionFields } from '@/modules/schemas';
import { useAccountMap, useCategoryMap } from '@/modules/common';
import { normalizeTxDraft } from './txUtils';

const KIND_LABEL: Record<Transaction['kind'], string> = { income: 'Income', expense: 'Expense', transfer: 'Transfer', refund: 'Refund', adjustment: 'Adjustment' };

export function signedAmount(t: Transaction): number {
  if (t.kind === 'income' || t.kind === 'refund') return t.amount;
  if (t.kind === 'expense') return -t.amount;
  if (t.kind === 'adjustment') return t.amount;
  return 0;
}

export function validateTx(d: Record<string, unknown>): Record<string, string> {
  const e: Record<string, string> = {};
  if (d.kind === 'transfer' && d.accountId && d.accountId === d.toAccountId) e.toAccountId = 'Choose a different account';
  if (d.kind !== 'adjustment' && typeof d.amount === 'number' && d.amount <= 0) e.amount = 'Enter an amount greater than zero';
  return e;
}

export function TransactionsTab({ accountId }: { accountId?: string }) {
  const accounts = useAccountMap();
  const cats = useCategoryMap();
  const accountList = useCollection<Account>('accounts');
  const fields = useMemo(() => transactionFields(), []);
  const catName = (t: Transaction) => (t.splits?.length ? 'Split' : t.categoryId ? (cats.get(t.categoryId)?.name ?? 'Unknown') : t.kind === 'transfer' ? 'Transfer' : 'Uncategorized');
  const accName = (id?: string) => (id ? (accounts.get(id)?.name ?? 'Deleted account') : '—');

  const columns: Column<Transaction>[] = [
    { key: 'date', label: 'Date', render: (t) => <span className="num text-muted">{formatDate(t.date, 'short')}</span>, sortValue: (t) => t.date },
    {
      key: 'payee',
      label: 'Description',
      render: (t) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{t.payee || KIND_LABEL[t.kind]}</div>
          {t.tags?.length ? <div className="truncate text-xs text-faint">{t.tags.map((x) => `#${x}`).join(' ')}</div> : null}
        </div>
      ),
      sortValue: (t) => (t.payee ?? '').toLowerCase(),
    },
    {
      key: 'category',
      label: 'Category',
      render: (t) => (
        <span className="inline-flex items-center gap-1.5 text-muted">
          <Dot color={t.categoryId ? cats.get(t.categoryId)?.color : undefined} />
          {catName(t)}
        </span>
      ),
      sortValue: catName,
      csv: catName,
      hideOnMobile: true,
    },
    {
      key: 'account',
      label: 'Account',
      render: (t) => (
        <span className="text-muted">
          {accName(t.accountId)}
          {t.kind === 'transfer' ? ` → ${accName(t.toAccountId)}` : ''}
        </span>
      ),
      sortValue: (t) => accName(t.accountId),
      csv: (t) => accName(t.accountId) + (t.kind === 'transfer' ? ` -> ${accName(t.toAccountId)}` : ''),
      hideOnMobile: true,
    },
    { key: 'kind', label: 'Type', render: (t) => <Badge tone={t.kind === 'income' || t.kind === 'refund' ? 'pos' : t.kind === 'expense' ? 'neutral' : 'info'}>{KIND_LABEL[t.kind]}</Badge>, hideOnMobile: true },
    {
      key: 'amount',
      label: 'Amount',
      align: 'right',
      render: (t) => (t.kind === 'transfer' ? <Money value={t.amount} className="text-muted" /> : <Money value={signedAmount(t)} sign colored />),
      sortValue: signedAmount,
      csv: (t) => (signedAmount(t) / 100).toFixed(2),
    },
  ];

  return (
    <CollectionView<Transaction>
      collection="transactions"
      title="Transaction"
      plural="Transactions"
      fields={fields}
      columns={columns}
      defaultSort={{ key: 'date', dir: 'desc' }}
      scope={accountId ? (t) => t.accountId === accountId || t.toAccountId === accountId : undefined}
      defaults={accountId ? { accountId } : undefined}
      search={(t) => `${t.payee ?? ''} ${t.notes ?? ''} ${(t.tags ?? []).join(' ')} ${catName(t)}`}
      filters={[
        { key: 'kind', label: 'Types', options: Object.entries(KIND_LABEL).map(([value, label]) => ({ value, label })), get: (t) => t.kind },
        ...(accountId ? [] : [{ key: 'account', label: 'Accounts', options: accountList.map((a) => ({ value: a.id, label: a.name })), get: (t: WithId<Transaction>) => t.accountId }]),
        { key: 'cat', label: 'Categories', options: [...cats.values()].map((c) => ({ value: c.id, label: c.name })), get: (t) => t.categoryId },
      ]}
      mobileRow={(t) => ({
        leading: (
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-raised text-muted">
            {t.kind === 'transfer' ? <ArrowLeftRight size={15} /> : <Dot color={t.categoryId ? cats.get(t.categoryId)?.color : undefined} className="h-2.5 w-2.5" />}
          </span>
        ),
        title: t.payee || KIND_LABEL[t.kind],
        subtitle: `${formatDate(t.date, 'short')} · ${catName(t)} · ${accName(t.accountId)}`,
        right: t.kind === 'transfer' ? <Money value={t.amount} className="text-muted" /> : <Money value={signedAmount(t)} sign colored />,
      })}
      emptyIcon={Receipt}
      emptyBody="Record income, spending, refunds and transfers. Transfers between your own accounts move money without counting as income or spending."
      dialog={{ beforeSave: normalizeTxDraft, extraValidate: validateTx }}
    />
  );
}
