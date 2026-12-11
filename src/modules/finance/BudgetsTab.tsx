import { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil, Plus, Target } from 'lucide-react';
import { addMonths, formatMonthKey, monthKey, today } from '@/lib/dates';
import { formatPercent } from '@/lib/money';
import { useCollection } from '@/data/store';
import type { Budget, Transaction } from '@/data/types';
import { budgetStatus, spendingByCategory, monthRange } from '@/domain/finance';
import { RecordDialog } from '@/components/crud/fields';
import { Badge, Button, Dot, EmptyState, IconButton, Kpi, Money, Panel, Progress } from '@/components/ui/primitives';
import { budgetFields } from '@/modules/schemas';
import { useCategoryMap } from '@/modules/common';

export function BudgetsTab() {
  const budgets = useCollection<Budget>('budgets');
  const txs = useCollection<Transaction>('transactions');
  const cats = useCategoryMap();
  const [month, setMonth] = useState(monthKey(today()));
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const fields = useMemo(() => budgetFields(), []);

  const status = useMemo(() => budgetStatus(budgets, txs, month).sort((a, b) => b.ratio - a.ratio), [budgets, txs, month]);
  const totalAvail = status.reduce((s, b) => s + b.available, 0);
  const totalSpent = status.reduce((s, b) => s + b.spent, 0);
  const budgeted = new Set(budgets.map((b) => b.categoryId));
  const unbudgeted = useMemo(() => [...spendingByCategory(txs, monthRange(month))].filter(([id, v]) => v > 0 && !budgeted.has(id)).sort((a, b) => b[1] - a[1]), [txs, month, budgets]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <IconButton icon={ChevronLeft} label="Previous month" variant="secondary" onClick={() => setMonth(monthKey(addMonths(`${month}-01`, -1)))} />
          <span className="min-w-[140px] text-center text-[14px] font-semibold">{formatMonthKey(month, true)}</span>
          <IconButton icon={ChevronRight} label="Next month" variant="secondary" onClick={() => setMonth(monthKey(addMonths(`${month}-01`, 1)))} />
        </div>
        <Button variant="primary" icon={Plus} onClick={() => setEditing(null)}>
          Add budget
        </Button>
      </div>

      {budgets.length === 0 ? (
        <EmptyState icon={Target} title="No budgets yet" body="Set a monthly limit per spending category. Optional rollover carries unused (or overspent) amounts into the next month." action={<Button variant="primary" icon={Plus} onClick={() => setEditing(null)}>Add budget</Button>} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
            <Kpi label="Budgeted" value={<Money value={totalAvail} noCents />} hint="Including rollover" />
            <Kpi label="Spent" value={<Money value={totalSpent} noCents />} hint={totalAvail ? `${formatPercent(totalSpent / totalAvail, 0)} used` : undefined} />
            <Kpi label="Remaining" value={<Money value={totalAvail - totalSpent} noCents colored />} className="col-span-2 xl:col-span-1" />
          </div>
          <Panel title="Category budgets" padded={false}>
            <ul className="divide-y divide-line">
              {status.map((s) => {
                const c = cats.get(s.categoryId);
                return (
                  <li key={s.budgetId} className="flex items-center gap-3 px-4 py-3 sm:px-5">
                    <div className="min-w-0 flex-1">
                      <div className="mb-1.5 flex items-center justify-between gap-2">
                        <span className="flex min-w-0 items-center gap-2 text-[13.5px] font-medium">
                          <Dot color={c?.color} />
                          <span className="truncate">{c?.name ?? 'Unknown category'}</span>
                          {s.state === 'over' ? <Badge tone="neg">Over</Badge> : s.state === 'warning' ? <Badge tone="warn">Near limit</Badge> : null}
                        </span>
                        <span className="num shrink-0 text-[12.5px] text-muted">
                          <Money value={s.spent} /> / <Money value={s.available} />
                        </span>
                      </div>
                      <Progress value={Math.min(1, s.ratio)} tone={s.state === 'over' ? 'neg' : s.state === 'warning' ? 'warn' : 'pos'} />
                      <div className="mt-1 flex justify-between text-[11.5px] text-faint">
                        <span>{s.remaining >= 0 ? <><Money value={s.remaining} /> left</> : <><Money value={-s.remaining} /> over</>}</span>
                        {s.carried !== 0 ? <span>Rollover <Money value={s.carried} sign /></span> : null}
                      </div>
                    </div>
                    <IconButton size="xs" icon={Pencil} label="Edit budget" onClick={() => setEditing(s.budgetId)} />
                  </li>
                );
              })}
            </ul>
          </Panel>
          {unbudgeted.length ? (
            <Panel title="Spending without a budget" subtitle={formatMonthKey(month, true)} padded={false}>
              <ul className="divide-y divide-line">
                {unbudgeted.map(([id, v]) => (
                  <li key={id} className="flex items-center justify-between gap-3 px-4 py-2.5 text-[13px] sm:px-5">
                    <span className="flex items-center gap-2">
                      <Dot color={cats.get(id)?.color} />
                      {cats.get(id)?.name ?? 'Uncategorized'}
                    </span>
                    <Money value={v} />
                  </li>
                ))}
              </ul>
            </Panel>
          ) : null}
        </>
      )}
      <RecordDialog open={editing !== undefined} onClose={() => setEditing(undefined)} collection="budgets" fields={fields} title="Budget" recordId={editing} defaults={{ startMonth: month }} />
    </div>
  );
}
