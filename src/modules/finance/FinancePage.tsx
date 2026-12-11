import { useEffect, useMemo, useState } from 'react';
import { ArrowDownLeft, ArrowUpRight, CalendarClock, PiggyBank, Plus, Scale, Store, TrendingUp, Wallet } from 'lucide-react';
import { RANGE_LABELS, type RangePreset, addMonths, comparisonRange, formatDate, formatMonthKey, rangeFor, relativeDays, startOfMonth, today } from '@/lib/dates';
import { formatPercent, pctChange } from '@/lib/money';
import { useCollection } from '@/data/store';
import { useSettings } from '@/data/settings';
import type { Account, Recurring, Transaction } from '@/data/types';
import { LIQUID_KINDS, accountBalances, cashFlow, forecastBalance, monthlyRecurringTotals, monthlySeries, spendingByCategory, topMerchants, upcomingRecurring } from '@/domain/finance';
import { AreaChart, BarChart, BarList, Donut, SERIES_COLORS } from '@/components/charts';
import { Badge, Button, EmptyState, Kpi, Money, PageHeader, Panel, Tabs } from '@/components/ui/primitives';
import { Select } from '@/components/ui/form';
import { openQuickAdd } from '@/app/QuickAdd';
import { setQuery, useLocation } from '@/app/router';
import { useCategoryMap, useFmt, useTab } from '@/modules/common';
import { TransactionsTab } from './TransactionsTab';
import { AccountsTab } from './AccountsTab';
import { BudgetsTab } from './BudgetsTab';
import { RecurringTab } from './RecurringTab';
import { ImportTab } from './ImportTab';
import { CategoriesTab } from './CategoriesTab';

const TABS = ['overview', 'transactions', 'accounts', 'budgets', 'recurring', 'import', 'categories'] as const;
type Tab = (typeof TABS)[number];
const LABELS: Record<Tab, string> = { overview: 'Overview', transactions: 'Transactions', accounts: 'Accounts', budgets: 'Budgets', recurring: 'Bills & subscriptions', import: 'Import', categories: 'Categories' };

export default function FinancePage() {
  const [tab, setTab] = useTab(TABS, 'overview');
  const { query } = useLocation();
  const accounts = useCollection<Account>('accounts');
  const txs = useCollection<Transaction>('transactions');

  // PWA shortcut: /finance?add=transaction
  useEffect(() => {
    if (query.get('add') === 'transaction') {
      setQuery({ add: null });
      openQuickAdd('transaction');
    }
  }, [query]);

  return (
    <>
      <PageHeader
        eyebrow="Money"
        title="Finance"
        subtitle="Manual-entry and CSV-import finances. No bank connection: balances are only as current as your entries."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => openQuickAdd('transaction')}>
            Transaction
          </Button>
        }
      >
        <Tabs
          value={tab}
          onChange={setTab}
          tabs={TABS.map((t) => ({ value: t, label: LABELS[t], count: t === 'transactions' ? txs.length : t === 'accounts' ? accounts.length : undefined }))}
        />
      </PageHeader>
      <div key={tab} className="animate-fade-in">
        {tab === 'overview' && <Overview />}
        {tab === 'transactions' && <TransactionsTab />}
        {tab === 'accounts' && <AccountsTab />}
        {tab === 'budgets' && <BudgetsTab />}
        {tab === 'recurring' && <RecurringTab />}
        {tab === 'import' && <ImportTab />}
        {tab === 'categories' && <CategoriesTab />}
      </div>
    </>
  );
}

const RANGES: RangePreset[] = ['mtd', 'last_month', '30d', '90d', 'ytd', '12m', 'last_year', 'all'];

function Overview() {
  const settings = useSettings();
  const accounts = useCollection<Account>('accounts');
  const txs = useCollection<Transaction>('transactions');
  const recurring = useCollection<Recurring>('recurring');
  const cats = useCategoryMap();
  const fmt = useFmt();
  const [preset, setPreset] = useState<RangePreset>('mtd');

  const ref = today(settings.timeZone);
  const range = rangeFor(preset, ref);
  const prev = comparisonRange(preset, range);
  const flow = useMemo(() => cashFlow(txs, range), [txs, range.start, range.end]); // eslint-disable-line react-hooks/exhaustive-deps
  const prevFlow = useMemo(() => cashFlow(txs, prev), [txs, prev.start, prev.end]); // eslint-disable-line react-hooks/exhaustive-deps
  const balances = useMemo(() => accountBalances(accounts, txs), [accounts, txs]);
  const liquid = accounts.filter((a) => !a.archived && LIQUID_KINDS.has(a.kind)).reduce((s, a) => s + (balances.get(a.id) ?? 0), 0);
  const series = useMemo(() => monthlySeries(txs, startOfMonth(addMonths(ref, -11)), ref), [txs, ref]);
  const spending = useMemo(() => [...spendingByCategory(txs, range)].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]), [txs, range.start, range.end]); // eslint-disable-line react-hooks/exhaustive-deps
  const upcoming = useMemo(() => upcomingRecurring(recurring, ref, 30), [recurring, ref]);
  const merchants = useMemo(() => topMerchants(txs, range), [txs, range.start, range.end]); // eslint-disable-line react-hooks/exhaustive-deps
  const largest = useMemo(() => txs.filter((t) => t.kind === 'expense' && t.date >= range.start && t.date <= range.end).sort((a, b) => b.amount - a.amount).slice(0, 6), [txs, range.start, range.end]); // eslint-disable-line react-hooks/exhaustive-deps
  const forecast = useMemo(() => forecastBalance(liquid, recurring, ref, 60), [liquid, recurring, ref]);
  const totals = monthlyRecurringTotals(recurring);
  const lowPoint = forecast.reduce((m, p) => (p.balance < m.balance ? p : m), forecast[0] ?? { date: ref, balance: liquid });

  if (accounts.length === 0 && txs.length === 0) {
    return (
      <EmptyState
        icon={Wallet}
        title="Start with your accounts"
        body="Add checking, savings, cards and loans with their current balances, then record transactions or import a bank CSV. Transfers between your own accounts are never counted as income or spending."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button variant="primary" icon={Plus} onClick={() => setQuery({ tab: 'accounts' })}>
              Add an account
            </Button>
            <Button onClick={() => setQuery({ tab: 'import' })}>Import bank CSV</Button>
          </div>
        }
      />
    );
  }

  const donut = spending.slice(0, 7).map(([id, v], i) => ({ label: cats.get(id)?.name ?? 'Uncategorized', value: v, color: cats.get(id)?.color ?? SERIES_COLORS[i % SERIES_COLORS.length] }));
  const rest = spending.slice(7).reduce((s, [, v]) => s + v, 0);
  if (rest > 0) donut.push({ label: 'Other', value: rest, color: 'var(--z-faint)' });

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[13px] text-muted">
          {formatDate(range.start)} – {formatDate(range.end)}
        </p>
        <Select aria-label="Period" value={preset} onChange={(e) => setPreset(e.target.value as RangePreset)} className="w-auto min-w-[150px]" options={RANGES.map((r) => ({ value: r, label: RANGE_LABELS[r] }))} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi icon={ArrowDownLeft} tone="pos" label="Income" value={<Money value={flow.income} noCents />} delta={pctChange(flow.income, prevFlow.income)} hint="vs previous period" />
        <Kpi icon={ArrowUpRight} tone="neg" label="Spending" value={<Money value={flow.expenses} noCents />} delta={pctChange(flow.expenses, prevFlow.expenses)} deltaInverse hint={flow.refunds ? `after ${fmt.money(flow.refunds)} refunds` : 'vs previous period'} />
        <Kpi icon={Scale} tone={flow.net >= 0 ? 'pos' : 'neg'} label="Net cash flow" value={<Money value={flow.net} sign noCents colored />} hint={flow.transferVolume ? `Transfers excluded (${fmt.money(flow.transferVolume, true)})` : 'Transfers excluded'} />
        <Kpi icon={PiggyBank} tone="accent" label="Savings rate" value={flow.savingsRate === null ? '—' : formatPercent(flow.savingsRate, 0)} hint="Net ÷ income" />
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Cash flow" subtitle="Last 12 months" icon={TrendingUp} className="xl:col-span-2">
          <BarChart
            sensitive
            data={series.map((p) => ({ label: formatMonthKey(p.month), values: [p.income, p.expenses] }))}
            series={[
              { key: 'income', label: 'Income', color: 'var(--z-pos)' },
              { key: 'expenses', label: 'Spending', color: 'var(--z-neg)' },
            ]}
            formatY={fmt.axis}
            height={300}
          />
        </Panel>
        <Panel title="Spending by category" subtitle={RANGE_LABELS[preset]}>
          {donut.length ? (
            <div className="flex flex-col items-center gap-4">
              <Donut sensitive data={donut} center={<Money value={flow.expenses + flow.refunds} noCents compact className="text-lg font-semibold" />} />
              <BarList sensitive items={donut.map((d) => ({ label: d.label, value: d.value, color: d.color }))} format={(v) => fmt.money(v)} />
            </div>
          ) : (
            <EmptyState compact title="No spending in this period" />
          )}
        </Panel>
      </div>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel
          title="Cash forecast"
          subtitle="Next 60 days · scheduled bills & income only"
          icon={CalendarClock}
          className="xl:col-span-2"
          actions={<Badge tone="neutral">Estimate</Badge>}
        >
          <AreaChart
            sensitive
            data={forecast}
            x={(p) => p.date}
            series={[{ key: 'bal', label: 'Projected cash', value: (p) => p.balance, color: 'var(--z-info)', area: true }]}
            formatY={fmt.axis}
            formatX={(l) => formatDate(l, 'short')}
            zeroBased={false}
            height={200}
          />
          <p className="mt-3 text-xs text-faint">
            Starts from today’s checking, savings and cash balances ({fmt.money(liquid)}) and applies only active recurring items. Lowest projected point: <Money value={lowPoint.balance} /> on {formatDate(lowPoint.date, 'short')}. Day-to-day spending is not included.
          </p>
        </Panel>
        <Panel title="Next 30 days" subtitle={`${upcoming.length} scheduled`} padded={false}>
          {upcoming.length ? (
            <ul className="max-h-[300px] divide-y divide-line overflow-y-auto" tabIndex={0} aria-label="Scheduled in the next 30 days">
              {upcoming.slice(0, 20).map((u) => (
                <li key={u.recurringId + u.date} className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium">{u.name}</div>
                    <div className="text-xs text-faint">
                      {formatDate(u.date, 'short')} · {relativeDays(u.date, ref)}
                      {u.isSubscription ? ' · subscription' : ''}
                    </div>
                  </div>
                  <Money value={u.kind === 'income' ? u.amount : -u.amount} sign colored className="text-[13px]" />
                </li>
              ))}
            </ul>
          ) : (
            <EmptyState compact title="Nothing scheduled" body="Add bills and recurring income under Bills & subscriptions." />
          )}
          <div className="grid grid-cols-3 gap-2 border-t border-line px-4 py-3 text-center sm:px-5">
            <div>
              <div className="text-[11px] text-faint">Monthly bills</div>
              <Money value={totals.expenses} noCents className="text-[13px] font-semibold" />
            </div>
            <div>
              <div className="text-[11px] text-faint">Subscriptions</div>
              <Money value={totals.subscriptions} noCents className="text-[13px] font-semibold" />
            </div>
            <div>
              <div className="text-[11px] text-faint">Recurring income</div>
              <Money value={totals.income} noCents className="text-[13px] font-semibold" />
            </div>
          </div>
        </Panel>
      </div>
      {merchants.length ? (
        <div className="grid gap-4 lg:grid-cols-2">
          <Panel title="Where the money went" subtitle={`Top merchants · ${RANGE_LABELS[preset]}`} icon={Store}>
            <BarList sensitive items={merchants.map((m) => ({ label: m.label, value: m.total, hint: `${m.count}×` }))} format={(v) => fmt.money(v)} />
          </Panel>
          <Panel title="Largest purchases" subtitle={RANGE_LABELS[preset]} padded={false}>
            <ul className="divide-y divide-line">
              {largest.map((t) => (
                <li key={t.id} className="flex items-center justify-between gap-3 px-4 py-2.5 sm:px-5">
                  <div className="min-w-0">
                    <div className="truncate text-[13px] font-medium">{t.payee || 'Expense'}</div>
                    <div className="text-xs text-faint">
                      {formatDate(t.date, 'short')}
                      {t.categoryId ? ` · ${cats.get(t.categoryId)?.name ?? ''}` : ' · Uncategorized'}
                    </div>
                  </div>
                  <Money value={-t.amount} sign className="text-[13px] font-semibold" />
                </li>
              ))}
            </ul>
          </Panel>
        </div>
      ) : null}
    </div>
  );
}
