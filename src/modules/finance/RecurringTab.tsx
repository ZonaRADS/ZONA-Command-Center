import { useMemo } from 'react';
import { CalendarClock, Check, ExternalLink, Repeat } from 'lucide-react';
import { CADENCE_LABELS, formatDate, relativeDays, today } from '@/lib/dates';
import { store, useCollection } from '@/data/store';
import type { Recurring, Transaction } from '@/data/types';
import { monthlyRecurringTotals, nextDue } from '@/domain/finance';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { Badge, IconButton, Kpi, Money } from '@/components/ui/primitives';
import { toast } from '@/components/ui/overlay';
import { recurringFields } from '@/modules/schemas';
import { normalizeTxDraft } from './txUtils';

/** Records the due occurrence as a real transaction and advances the schedule. */
export function markPaid(r: Recurring & { id: string }) {
  const due = nextDue(r);
  if (!due) return;
  if (!r.accountId) {
    store.update<Recurring>('recurring', r.id, { lastPostedDate: due });
    toast(`${r.name} marked done for ${formatDate(due, 'short')}`, { tone: 'info', body: 'No account is linked, so no transaction was recorded.' });
    return;
  }
  store.batch(() => {
    store.create('transactions', normalizeTxDraft({ date: due, kind: r.kind, amount: r.amount, accountId: r.accountId!, categoryId: r.categoryId, payee: r.name, recurringId: r.id } satisfies Transaction as Record<string, unknown>));
    store.update<Recurring>('recurring', r.id, { lastPostedDate: due });
  });
  toast(`Recorded ${r.name}`, { tone: 'success', body: `Transaction added for ${formatDate(due, 'short')}.` });
}

export function RecurringTab() {
  const recurring = useCollection<Recurring>('recurring');
  const totals = monthlyRecurringTotals(recurring);
  const fields = useMemo(() => recurringFields(), []);
  const ref = today();

  const columns: Column<Recurring>[] = [
    {
      key: 'name',
      label: 'Name',
      render: (r) => (
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 truncate font-medium">
            {r.name}
            {r.isSubscription ? <Badge tone="info">Subscription</Badge> : null}
            {!r.active ? <Badge>Paused</Badge> : null}
          </div>
          {r.cancelBy ? <div className="text-xs text-warn">Cancel by {formatDate(r.cancelBy, 'short')}</div> : null}
        </div>
      ),
      sortValue: (r) => r.name.toLowerCase(),
    },
    { key: 'cadence', label: 'Repeats', render: (r) => <span className="text-muted">{CADENCE_LABELS[r.cadence]}</span>, hideOnMobile: true },
    {
      key: 'next',
      label: 'Next due',
      render: (r) => {
        const d = nextDue(r);
        return d ? (
          <span className={d < ref ? 'text-neg' : 'text-muted'}>
            {formatDate(d, 'short')} <span className="text-xs text-faint">({relativeDays(d, ref)})</span>
          </span>
        ) : (
          <span className="text-faint">—</span>
        );
      },
      sortValue: (r) => nextDue(r) ?? '9999',
    },
    { key: 'amount', label: 'Amount', align: 'right', render: (r) => <Money value={r.kind === 'income' ? r.amount : -r.amount} sign colored />, sortValue: (r) => (r.kind === 'income' ? r.amount : -r.amount) },
    {
      key: 'actions',
      label: '',
      align: 'right',
      render: (r) => (
        <span className="inline-flex items-center gap-1" onClick={(e) => e.stopPropagation()}>
          {r.url && /^https:\/\//.test(r.url) ? (
            <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex h-7 w-7 items-center justify-center rounded-md text-muted hover:bg-hover hover:text-fg" aria-label={`Manage ${r.name}`}>
              <ExternalLink size={14} />
            </a>
          ) : null}
          {nextDue(r) ? <IconButton size="xs" icon={Check} label={`Mark ${r.name} paid`} onClick={() => markPaid(r)} /> : null}
        </span>
      ),
      csv: () => '',
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi icon={CalendarClock} label="Bills per month" value={<Money value={totals.expenses} noCents />} hint="Normalized to monthly" />
        <Kpi icon={Repeat} label="Subscriptions" value={<Money value={totals.subscriptions} noCents />} hint={`${recurring.filter((r) => r.isSubscription && r.active).length} active`} />
        <Kpi label="Recurring income" value={<Money value={totals.income} noCents />} hint="Per month" />
        <Kpi label="Subscriptions per year" value={<Money value={totals.subscriptions * 12} noCents />} hint="If nothing changes" />
      </div>
      <CollectionView<Recurring>
        collection="recurring"
        title="Recurring item"
        plural="Recurring items"
        fields={fields}
        columns={columns}
        defaultSort={{ key: 'next', dir: 'asc' }}
        search={(r) => `${r.name} ${r.notes ?? ''}`}
        filters={[
          { key: 'type', label: 'Types', options: [{ value: 'expense', label: 'Bills / expenses' }, { value: 'income', label: 'Income' }, { value: 'sub', label: 'Subscriptions' }], get: (r) => (r.isSubscription ? 'sub' : r.kind) },
        ]}
        mobileRow={(r) => {
          const d = nextDue(r);
          return {
            title: r.name,
            subtitle: `${CADENCE_LABELS[r.cadence]}${d ? ` · next ${formatDate(d, 'short')}` : ''}`,
            right: <Money value={r.kind === 'income' ? r.amount : -r.amount} sign colored />,
          };
        }}
        emptyIcon={Repeat}
        emptyBody="Track bills, subscriptions and recurring income. Mark an item paid to record the real transaction and move to the next due date."
      />
    </div>
  );
}
