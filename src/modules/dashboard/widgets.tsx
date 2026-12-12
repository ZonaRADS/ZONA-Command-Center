import { QUICK_ADD_ITEMS } from '@/app/QuickAdd';
import { LivePrices } from './LivePricesWidget';
import { type ReactNode, createContext, useContext, useMemo } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Banknote,
  BarChart3,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  CheckSquare,
  Circle,
  CreditCard,
  Flame,
  Gamepad2,
  Gauge,
  Landmark,
  Layers,
  LineChart,
  PiggyBank,
  Receipt,
  ShoppingBag,
  Sparkles,
  Target,
  Timer,
  TrendingDown,
  TrendingUp,
  Trophy,
  Users,
  Wallet,
} from 'lucide-react';
import type { RobloxGameStats } from '@shared/protocol';
import { cn } from '@/lib/cn';
import { greetingFor, type DateRange, type ISODate, RANGE_LABELS, type RangePreset, addDays, diffDays, formatDate, formatMonthKey, comparisonRange, rangeFor, relativeDays, today, monthKey, relativeTime } from '@/lib/dates';
import { formatAxisMoney, formatMoney, formatNumber, formatPercent, pctChange } from '@/lib/money';
import { store, useCollection } from '@/data/store';
import { useCategories, useInsights } from '@/data/hooks';
import { useRobloxSummary, useRobloxAvailability } from '@/data/remote';
import type { Account, Habit, HabitLog, NetWorthSnapshot, RobloxFinance, Settings, Task, WithId } from '@/data/types';
import { LIQUID_KINDS, accountBalances, budgetStatus, cashFlow, isLiability, monthlySeries, spendingByCategory, upcomingRecurring } from '@/domain/finance';
import { computeNetWorth, type NetWorthBreakdown } from '@/domain/wealth';
import { PIPELINE_STAGES, dailyRevenue, profitAndLoss } from '@/domain/business';
import { robloxFinanceSummary } from '@/domain/roblox';
import { habitStats, isScheduled, sortTasks } from '@/domain/work';
import { dailyBriefing } from '@/domain/insights';
import { AreaChart, BarChart, BarList, Donut, Legend, SERIES_COLORS } from '@/components/charts';
import { Badge, Delta, EmptyState, Kpi, Money, Panel, Progress, Sensitive, type IconType } from '@/components/ui/primitives';
import { Link, navigate } from '@/app/router';
import { InsightRow } from '@/app/NotificationCenter';
import { openQuickAdd } from '@/app/QuickAdd';
import { completeTask } from '@/modules/productivity/taskActions';
import { useInsightData } from '@/data/hooks';

// ── Shared computations for all widgets (memoized once per render of the dashboard) ──
interface DashData {
  ref: ISODate;
  range: DateRange;
  rangeLabel: string;
  prev: DateRange;
  settings: Settings;
  nw: NetWorthBreakdown;
  balances: Map<string, number>;
  liquid: number;
  flow: ReturnType<typeof cashFlow>;
  prevFlow: ReturnType<typeof cashFlow>;
  snapshots: WithId<NetWorthSnapshot>[];
  hasFinance: boolean;
  data: ReturnType<typeof useInsightData>;
}
const DashContext = createContext<DashData | null>(null);
export const useDash = () => useContext(DashContext)!;

export function DashProvider({ preset, children }: { preset: RangePreset; children: ReactNode }) {
  const data = useInsightData();
  const snapshots = useCollection<NetWorthSnapshot>('netWorthSnapshots');
  const value = useMemo<DashData>(() => {
    const ref = today(data.settings.timeZone);
    const range = rangeFor(preset, ref);
    const prev = comparisonRange(preset, range);
    const balances = accountBalances(data.accounts, data.transactions);
    const nw = computeNetWorth({ accounts: data.accounts, transactions: data.transactions, assets: data.assets, holdings: data.holdings, investmentTx: data.investmentTx });
    const liquid = data.accounts.filter((a) => LIQUID_KINDS.has(a.kind) && !a.archived).reduce((s, a) => s + (balances.get(a.id) ?? 0), 0);
    return {
      ref,
      range,
      prev,
      rangeLabel: RANGE_LABELS[preset],
      settings: data.settings,
      nw,
      balances,
      liquid,
      flow: cashFlow(data.transactions, range),
      prevFlow: cashFlow(data.transactions, prev),
      snapshots: [...snapshots].sort((a, b) => a.date.localeCompare(b.date)),
      hasFinance: data.accounts.length > 0 || data.assets.length > 0,
      data,
    };
  }, [data, snapshots, preset]);
  return <DashContext.Provider value={value}>{children}</DashContext.Provider>;
}


function NeedsData({ icon, title, body, to, action }: { icon: IconType; title: string; body: string; to?: string; action?: () => void }) {
  return (
    <EmptyState
      compact
      icon={icon}
      title={title}
      body={body}
      action={
        to || action ? (
          <button type="button" onClick={() => (action ? action() : navigate(to!))} className="inline-flex items-center gap-1 text-[12.5px] font-semibold text-accent hover:underline">
            Get started <ArrowRight size={13} />
          </button>
        ) : undefined
      }
    />
  );
}

// ── KPI widgets ─────────────────────────────────────────────────────────────
function NetWorthKpi() {
  const d = useDash();
  const prevSnap = d.snapshots.filter((s) => s.date < d.range.start).at(-1);
  return (
    <Kpi
      icon={Landmark}
      tone="accent"
      label="Net worth"
      value={d.hasFinance ? <Money value={d.nw.netWorth} noCents /> : '—'}
      delta={prevSnap ? pctChange(d.nw.netWorth, prevSnap.netWorth) : undefined}
      hint={prevSnap ? `vs ${formatDate(prevSnap.date, 'short')}` : d.hasFinance ? 'Add a snapshot to track growth' : 'Add accounts or assets'}
    />
  );
}
function NetWorthGrowthKpi() {
  const d = useDash();
  const first = d.snapshots.find((s) => s.date >= rangeFor('ytd', d.ref).start) ?? d.snapshots[0];
  const change = first ? d.nw.netWorth - first.netWorth : null;
  return <Kpi icon={TrendingUp} tone="pos" label="Net worth growth" value={change === null ? '—' : <Money value={change} sign noCents />} delta={first ? pctChange(d.nw.netWorth, first.netWorth) : undefined} hint={first ? `since ${formatDate(first.date, 'short')}` : 'Needs snapshot history'} />;
}
function CashKpi() {
  const d = useDash();
  return <Kpi icon={Wallet} tone="info" label="Available cash" value={d.hasFinance ? <Money value={d.liquid} noCents /> : '—'} hint="Checking, savings & cash" />;
}
function IncomeKpi() {
  const d = useDash();
  return <Kpi icon={TrendingUp} tone="pos" label={`Income · ${d.rangeLabel}`} value={<Money value={d.flow.income} noCents />} delta={pctChange(d.flow.income, d.prevFlow.income)} hint="vs previous period" />;
}
function ExpensesKpi() {
  const d = useDash();
  return <Kpi icon={TrendingDown} tone="neg" label={`Expenses · ${d.rangeLabel}`} value={<Money value={d.flow.expenses} noCents />} delta={pctChange(d.flow.expenses, d.prevFlow.expenses)} deltaInverse hint="vs previous period" />;
}
function ProfitKpi() {
  const d = useDash();
  return <Kpi icon={PiggyBank} tone="accent" label={`Net cash flow · ${d.rangeLabel}`} value={<Money value={d.flow.net} noCents colored sign />} hint={`${formatMoney(d.prevFlow.net, { noCents: true, compact: true })} previous period`} />;
}
function SavingsRateKpi() {
  const d = useDash();
  return <Kpi icon={Gauge} tone="pos" label="Savings rate" value={d.flow.savingsRate === null ? '—' : <Sensitive>{formatPercent(d.flow.savingsRate, 1)}</Sensitive>} hint={`${d.rangeLabel} · net ÷ income`} />;
}
function DebtKpi() {
  const d = useDash();
  return <Kpi icon={CreditCard} tone="neg" label="Outstanding debt" value={<Money value={d.nw.liabilities} noCents />} hint={d.nw.debtToAsset !== null ? `${formatPercent(d.nw.debtToAsset, 0)} of assets` : 'No liabilities recorded'} />;
}
function InvestmentsKpi() {
  const d = useDash();
  return <Kpi icon={LineChart} tone="accent" label="Investments" value={<Money value={d.nw.investments} noCents />} hint="Brokerage + unlinked holdings" />;
}
function BizRevenueTodayKpi() {
  const d = useDash();
  const r = { start: d.ref, end: d.ref };
  const pl = profitAndLoss(d.data.sales, d.data.bizExpenses, r);
  const y = profitAndLoss(d.data.sales, d.data.bizExpenses, { start: addDays(d.ref, -1), end: addDays(d.ref, -1) });
  return <Kpi icon={ShoppingBag} tone="info" label="Business revenue today" value={<Money value={pl.netRevenue} noCents />} delta={pctChange(pl.netRevenue, y.netRevenue)} hint={`${pl.orders} orders · vs yesterday`} />;
}
function BizProfitKpi() {
  const d = useDash();
  const pl = profitAndLoss(d.data.sales, d.data.bizExpenses, d.range);
  const prev = profitAndLoss(d.data.sales, d.data.bizExpenses, d.prev);
  return <Kpi icon={Briefcase} tone="pos" label={`Business profit · ${d.rangeLabel}`} value={<Money value={pl.netProfit} noCents colored />} delta={pctChange(pl.netProfit, prev.netProfit)} hint={pl.netMargin !== null ? `${formatPercent(pl.netMargin, 0)} margin` : 'All businesses'} />;
}
function ActiveSalesKpi() {
  const d = useDash();
  const open = d.data.sales.filter((s) => PIPELINE_STAGES.includes(s.stage));
  return <Kpi icon={Receipt} tone="warn" label="Active sales pipeline" value={<Money value={open.reduce((s, x) => s + x.amount, 0)} noCents />} hint={`${open.length} open deals`} />;
}
function RobloxCcuKpi() {
  const avail = useRobloxAvailability();
  const { data, loading } = useRobloxSummary();
  const owned = useCollection<{ universeId: number; role: string }>('robloxGames').filter((g) => g.role === 'owned').map((g) => g.universeId);
  const games = (data?.games ?? []).filter((g) => owned.includes(g.universeId));
  const total = games.reduce((s, g) => s + (g.playing ?? 0), 0);
  return (
    <Kpi
      icon={Users}
      tone="pos"
      label="Playing now"
      value={avail === 'unavailable' ? '—' : loading && !data ? '…' : formatNumber(total)}
      hint={avail === 'unavailable' ? 'Requires the cloud backend' : `${games.length} owned ${games.length === 1 ? 'game' : 'games'} · updated ${data ? relativeTime(Math.max(...games.map((g) => g.lastOkAt ?? 0), 0)) : '—'}`}
    >
      <span className="absolute right-4 top-4 flex h-2 w-2">
        {total > 0 ? <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-pos opacity-60" /> : null}
        <span className={cn('relative inline-flex h-2 w-2 rounded-full', total > 0 ? 'bg-pos' : 'bg-faint')} />
      </span>
    </Kpi>
  );
}
function RobloxPeakKpi() {
  const { data } = useRobloxSummary();
  const owned = useCollection<{ universeId: number; role: string }>('robloxGames').filter((g) => g.role === 'owned').map((g) => g.universeId);
  const games = (data?.games ?? []).filter((g) => owned.includes(g.universeId));
  const peakToday = games.reduce((s, g) => s + (g.peakToday ?? 0), 0);
  const record = Math.max(0, ...games.map((g) => g.recordPeak));
  return <Kpi icon={Trophy} tone="warn" label="Observed peak today" value={data ? formatNumber(peakToday) : '—'} hint={record ? `Best single-game record ${formatNumber(record)} (sampled)` : 'Sampled every ~5 min'} />;
}
function RobloxRevenueKpi() {
  const d = useDash();
  const entries = useCollection<RobloxFinance>('robloxFinance');
  const s = robloxFinanceSummary(entries, d.settings.devexRate, rangeFor('mtd', d.ref));
  const prev = robloxFinanceSummary(entries, d.settings.devexRate, rangeFor('last_month', d.ref));
  return <Kpi icon={Banknote} tone="accent" label="Robux earned · this month" value={<Sensitive>{formatNumber(s.earned)} R$</Sensitive>} delta={pctChange(s.earned, prev.earned)} hint={`≈ ${formatMoney(Math.round(s.earned * d.settings.devexRate * 100), { noCents: true })} at DevEx rate (estimate)`} />;
}
function ActiveProjectsKpi() {
  const d = useDash();
  const active = d.data.projects.filter((p) => p.status === 'active');
  const late = active.filter((p) => p.dueDate && p.dueDate < d.ref).length;
  return <Kpi icon={Layers} tone="info" label="Active projects" value={active.length} hint={late ? `${late} past due` : 'All on schedule'} />;
}
function OpenTasksKpi() {
  const d = useDash();
  const open = d.data.tasks.filter((t) => t.status !== 'done');
  const overdue = open.filter((t) => t.due && t.due < d.ref).length;
  return <Kpi icon={CheckSquare} tone="accent" label="Open tasks" value={open.length} hint={overdue ? `${overdue} overdue` : `${open.filter((t) => t.due === d.ref).length} due today`} />;
}
function GoalProgressKpi() {
  const d = useDash();
  const goals = d.data.goals.filter((g) => g.status === 'active');
  const avg = goals.length ? goals.reduce((s, g) => s + Math.max(0, Math.min(1, (g.currentValue - (g.startValue ?? 0)) / (g.targetValue - (g.startValue ?? 0) || 1))), 0) / goals.length : null;
  return (
    <Kpi icon={Target} tone="pos" label="Goal progress" value={avg === null ? '—' : formatPercent(avg, 0)} hint={`${goals.length} active goals · average`}>
      {avg !== null ? <Progress value={avg} tone="pos" className="mt-1" /> : null}
    </Kpi>
  );
}

// ── Panel widgets ───────────────────────────────────────────────────────────
const BRIEFING_ACTIONS = QUICK_ADD_ITEMS.filter((q) => q.id === 'transaction' || q.id === 'task' || q.id === 'note').map((q) => ({ id: q.id, label: `Add ${q.label.toLowerCase()}`, icon: q.icon }));

function Briefing() {
  const d = useDash();
  const lines = dailyBriefing(d.data, d.ref);
  const greet = greetingFor(d.settings.timeZone);
  return (
    <Panel className="relative overflow-hidden" bodyClassName="flex flex-1 flex-col">
      <div className="pointer-events-none absolute -right-16 -top-24 h-64 w-64 animate-glow-pulse rounded-full bg-accent blur-3xl [--glow-o:0.13]" />
      <div className="pointer-events-none absolute -bottom-24 -left-10 h-56 w-56 rounded-full bg-accent-2 opacity-[0.08] blur-3xl" />
      <div className="hud-corners pointer-events-none absolute inset-2 rounded-[10px] opacity-70" aria-hidden />
      <div className="scan-beam" aria-hidden />
      <div className="relative flex flex-1 flex-col">
        <div className="eyebrow mb-2 flex items-center gap-1.5">
          <Sparkles size={12} className="icon-glow text-accent" /> Daily briefing · {formatDate(d.ref, 'long')}
        </div>
        <h2 className="text-gradient text-[22px] font-bold tracking-[-0.03em] sm:text-[26px]">Here’s your day{greet === 'Working late' ? ', working late' : ''}.</h2>
        {lines.length ? (
          <ul className="mt-3 flex flex-col gap-1.5">
            {lines.map((l) => (
              <li key={l} className="flex gap-2 text-[13.5px] leading-relaxed text-muted">
                <span className="mt-[8px] h-1.5 w-1.5 shrink-0 rotate-45 rounded-[1px] bg-accent shadow-[0_0_8px_rgb(var(--z-glow-rgb)/0.9)]" />
                <Sensitive>{l}</Sensitive>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-2 text-[13.5px] text-muted">Your briefing builds itself from your accounts, tasks, calendar, businesses and games. Add a few records to see it come alive.</p>
        )}
        <div className="mt-auto flex flex-wrap gap-2 pt-5">
          {BRIEFING_ACTIONS.map((a) => (
            <button
              key={a.id}
              type="button"
              onClick={() => openQuickAdd(a.id)}
              className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-base/60 px-3 text-[12.5px] font-medium text-muted transition-[border-color,color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-accent/50 hover:text-fg hover:shadow-[0_0_16px_-4px_rgb(var(--z-glow-rgb)/0.6)] active:translate-y-0"
            >
              <a.icon size={13} aria-hidden /> {a.label}
            </button>
          ))}
          <button type="button" onClick={() => navigate('/time')} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-line bg-base/60 px-3 text-[12.5px] font-medium text-muted transition-[border-color,color,box-shadow,transform] duration-200 hover:-translate-y-px hover:border-accent/50 hover:text-fg hover:shadow-[0_0_16px_-4px_rgb(var(--z-glow-rgb)/0.6)] active:translate-y-0">
            <Timer size={13} aria-hidden /> Start focus
          </button>
        </div>
      </div>
    </Panel>
  );
}

function Alerts() {
  const { active } = useInsights();
  return (
    <Panel title="Needs attention" icon={AlertTriangle} actions={<Badge tone={active.some((a) => a.severity === 'critical') ? 'neg' : 'neutral'}>{active.length}</Badge>} padded={false}>
      {active.length === 0 ? (
        <EmptyState compact icon={CheckCircle2} title="Nothing needs you right now" body="Budgets, bills, deadlines and alerts are all clear." />
      ) : (
        <div className="max-h-[300px] divide-y divide-line overflow-y-auto" tabIndex={0} role="region" aria-label="Items needing attention">
          {active.slice(0, 8).map((i) => (
            <InsightRow key={i.key} i={i} onOpen={() => i.link && navigate(i.link)} />
          ))}
        </div>
      )}
    </Panel>
  );
}

function NetWorthChart() {
  const d = useDash();
  const series = [...d.snapshots.map((s) => ({ date: s.date, nw: s.netWorth, assets: s.assets, liabilities: s.liabilities })), ...(d.hasFinance ? [{ date: d.ref, nw: d.nw.netWorth, assets: d.nw.assets, liabilities: d.nw.liabilities }] : [])].filter((p, i, arr) => arr.findIndex((x) => x.date === p.date) === i);
  return (
    <Panel
      title="Net worth"
      subtitle="Monthly snapshots + today"
      icon={Landmark}
      actions={
        <Link to="/wealth" className="text-xs font-medium text-muted hover:text-fg">
          Details
        </Link>
      }
    >
      {series.length < 2 ? (
        <NeedsData icon={Landmark} title="Net worth history starts with your first snapshot" body="Add accounts and assets, then ZONA records a snapshot each month so you can see the trend." to="/wealth" />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-end gap-x-6 gap-y-2">
            <div>
              <div className="num text-[28px] font-semibold tracking-[-0.03em]">
                <Money value={d.nw.netWorth} noCents />
              </div>
              <div className="mt-1 flex items-center gap-2 text-xs text-faint">
                <Delta value={pctChange(d.nw.netWorth, series[0]!.nw)} /> since {formatDate(series[0]!.date, 'month')}
              </div>
            </div>
            <Legend items={[{ label: 'Net worth', color: SERIES_COLORS[0] }, { label: 'Assets', color: SERIES_COLORS[1] }, { label: 'Liabilities', color: 'var(--z-neg)' }]} />
          </div>
          <AreaChart
            data={series}
            x={(p) => p.date}
            series={[
              { key: 'nw', label: 'Net worth', value: (p) => p.nw },
              { key: 'assets', label: 'Assets', value: (p) => p.assets, area: false, dashed: true },
              { key: 'liab', label: 'Liabilities', value: (p) => p.liabilities, area: false, color: 'var(--z-neg)' },
            ]}
            formatY={(v) => formatAxisMoney(v, d.settings.currency)}
            formatX={(l) => formatMonthKey(monthKey(l))}
            formatTooltipX={(l) => formatDate(l)}
            sensitive
            height={230}
          />
        </>
      )}
    </Panel>
  );
}

function CashflowChart() {
  const d = useDash();
  const start = addDays(rangeFor('12m', d.ref).start, 0);
  const months = monthlySeries(d.data.transactions, start, d.ref);
  const hasData = months.some((x) => x.income || x.expenses);
  return (
    <Panel title="Cash flow" subtitle="Income vs. expenses, last 12 months" icon={BarChart3} actions={<Legend items={[{ label: 'Income', color: 'var(--z-pos)' }, { label: 'Expenses', color: 'var(--z-accent)' }]} />}>
      {hasData ? (
        <BarChart
          data={months.map((p) => ({ label: formatMonthKey(p.month), values: [p.income, p.expenses], tooltip: formatMonthKey(p.month, true) }))}
          series={[
            { key: 'income', label: 'Income', color: 'var(--z-pos)' },
            { key: 'expenses', label: 'Expenses', color: 'var(--z-accent)' },
          ]}
          formatY={(v) => formatAxisMoney(v, d.settings.currency)}
          sensitive
          height={230}
        />
      ) : (
        <NeedsData icon={BarChart3} title="No transactions yet" body="Add transactions or import a bank CSV to see monthly cash flow." to="/finance?tab=import" />
      )}
    </Panel>
  );
}

function SpendingCategories() {
  const d = useDash();
  const cats = useCategories();
  const by = spendingByCategory(d.data.transactions, d.range);
  const items = [...by.entries()]
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([id, v]) => ({ label: cats.find((c) => c.id === id)?.name ?? 'Uncategorized', value: v, color: cats.find((c) => c.id === id)?.color }));
  const total = items.reduce((s, i) => s + i.value, 0);
  return (
    <Panel title="Spending by category" subtitle={d.rangeLabel} icon={Receipt}>
      {items.length === 0 ? (
        <NeedsData icon={Receipt} title="No spending in this period" body="Expenses you record will be grouped by category here." />
      ) : (
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <Donut
            data={items.slice(0, 7)}
            size={136}
            sensitive
            center={
              <>
                <div className="text-[10.5px] text-faint">Total</div>
                <div className="num text-[15px] font-semibold">
                  <Money value={total} noCents compact />
                </div>
              </>
            }
          />
          <div className="min-w-0 flex-1">
            <BarList items={items.slice(0, 6)} format={(v) => formatMoney(v, { noCents: true })} sensitive />
          </div>
        </div>
      )}
    </Panel>
  );
}

function UpcomingBills() {
  const d = useDash();
  const items = upcomingRecurring(d.data.recurring, d.ref, 30).filter((u) => u.kind === 'expense').slice(0, 7);
  const total = items.reduce((s, i) => s + i.amount, 0);
  return (
    <Panel title="Upcoming bills" subtitle="Next 30 days" icon={CalendarDays} actions={items.length ? <Money value={total} noCents className="text-[13px] font-semibold" /> : null} padded={false}>
      {items.length === 0 ? (
        <NeedsData icon={CalendarDays} title="No upcoming bills" body="Add recurring bills and subscriptions to see what's due." to="/finance?tab=recurring" />
      ) : (
        <ul className="divide-y divide-line">
          {items.map((u) => {
            const days = diffDays(u.date, d.ref);
            return (
              <li key={`${u.recurringId}-${u.date}`} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <div className={cn('flex h-9 w-9 shrink-0 flex-col items-center justify-center rounded-lg text-center ring-1 ring-inset', days < 0 ? 'bg-neg-soft text-neg ring-transparent' : days <= 3 ? 'bg-warn-soft text-warn ring-transparent' : 'bg-raised text-muted ring-line')}>
                  <span className="text-[9px] font-semibold uppercase leading-none">{formatDate(u.date, 'short').split(' ')[0]}</span>
                  <span className="num text-[13px] font-semibold leading-tight">{u.date.slice(8)}</span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-medium">{u.name}</div>
                  <div className="text-xs text-faint">
                    {relativeDays(u.date, d.ref)}
                    {u.isSubscription ? ' · subscription' : ''}
                  </div>
                </div>
                <Money value={u.amount} className="text-[13.5px] font-medium" />
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function Budgets() {
  const d = useDash();
  const cats = useCategories();
  const status = budgetStatus(d.data.budgets, d.data.transactions, monthKey(d.ref)).sort((a, b) => b.ratio - a.ratio);
  return (
    <Panel title="Budgets" subtitle={formatMonthKey(monthKey(d.ref), true)} icon={PiggyBank}>
      {status.length === 0 ? (
        <NeedsData icon={PiggyBank} title="No budgets yet" body="Set monthly limits per category to track remaining budget." to="/finance?tab=budgets" />
      ) : (
        <ul className="flex flex-col gap-3.5">
          {status.slice(0, 6).map((b) => (
            <li key={b.budgetId}>
              <div className="mb-1.5 flex items-center justify-between gap-2 text-[13px]">
                <span className="truncate font-medium">{cats.find((c) => c.id === b.categoryId)?.name ?? 'Category'}</span>
                <span className="num shrink-0 text-xs text-muted">
                  <Money value={b.spent} noCents /> / <Money value={b.available} noCents />
                </span>
              </div>
              <Progress value={b.ratio} tone="auto" />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function AccountsWidget() {
  const d = useDash();
  const accounts = d.data.accounts.filter((a) => !a.archived);
  return (
    <Panel title="Accounts" icon={Wallet} padded={false} actions={<Link to="/finance?tab=accounts" className="text-xs font-medium text-muted hover:text-fg">Manage</Link>}>
      {accounts.length === 0 ? (
        <NeedsData icon={Wallet} title="No accounts yet" body="Add checking, savings, cards, loans and investment accounts." to="/finance?tab=accounts" />
      ) : (
        <ul className="divide-y divide-line">
          {accounts.slice(0, 7).map((a: WithId<Account>) => (
            <li key={a.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
              <span className="h-7 w-1 rounded-full" style={{ background: a.color ?? 'var(--z-line-strong)' }} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-medium">{a.name}</div>
                <div className="truncate text-xs text-faint">{a.institution ?? a.kind.replace('_', ' ')}</div>
              </div>
              <Money value={isLiability(a.kind) ? -(d.balances.get(a.id) ?? 0) : (d.balances.get(a.id) ?? 0)} className="text-[13.5px] font-medium" colored={isLiability(a.kind)} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Allocation() {
  const d = useDash();
  const items = Object.entries(d.nw.byGroup)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([label, value]) => ({ label, value }));
  return (
    <Panel title="Asset allocation" icon={Activity}>
      {items.length === 0 ? (
        <NeedsData icon={Activity} title="No assets yet" body="Allocation appears once accounts, holdings or assets are added." to="/wealth" />
      ) : (
        <div className="flex items-center gap-5">
          <Donut data={items} size={128} sensitive center={<span className="text-[11px] text-faint">{items.length} classes</span>} />
          <div className="min-w-0 flex-1">
            <BarList items={items} format={(v) => formatPercent(v / d.nw.assets, 1)} />
          </div>
        </div>
      )}
    </Panel>
  );
}

function RobloxGames() {
  const avail = useRobloxAvailability();
  const { data, loading, error } = useRobloxSummary();
  const registered = useCollection<{ universeId: number; role: string }>('robloxGames');
  const games: RobloxGameStats[] = (data?.games ?? []).filter((g) => registered.some((r) => r.universeId === g.universeId));
  return (
    <Panel title="Roblox studio" subtitle={data ? `Public stats · sampled every ${data.effectiveIntervalMinutes} min` : undefined} icon={Gamepad2} padded={false} actions={<Link to="/roblox" className="text-xs font-medium text-muted hover:text-fg">Open studio</Link>}>
      {avail === 'unavailable' ? (
        <NeedsData icon={Gamepad2} title="Live Roblox stats need the cloud backend" body="Player counts are collected by your Cloudflare Worker every 5 minutes. Deploy it to enable live tracking — manual metrics work everywhere." to="/roblox" />
      ) : registered.length === 0 ? (
        <NeedsData icon={Gamepad2} title="Track your first game" body="Paste a roblox.com/games/… link to start recording concurrent players, visits and favorites." to="/roblox" />
      ) : loading && !data ? (
        <div className="p-5 text-xs text-faint">Loading live stats…</div>
      ) : error && !data ? (
        <div className="p-5 text-xs text-neg">{error}</div>
      ) : (
        <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Live game stats">
          <table className="w-full text-[13px]">
            <thead>
              <tr className="border-b border-line text-left text-[11px] uppercase tracking-[0.05em] text-faint">
                <th className="px-5 py-2 font-medium">Experience</th>
                <th className="px-3 py-2 text-right font-medium">Playing</th>
                <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">Peak today</th>
                <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Record</th>
                <th className="hidden px-3 py-2 text-right font-medium md:table-cell">Visits 24h</th>
                <th className="hidden px-3 py-2 text-right font-medium lg:table-cell">Approval</th>
              </tr>
            </thead>
            <tbody>
              {games.map((g) => {
                const appr = g.upVotes !== null && g.downVotes !== null && g.upVotes + g.downVotes > 0 ? g.upVotes / (g.upVotes + g.downVotes) : null;
                return (
                  <tr key={g.universeId} className="cursor-pointer border-b border-line/60 last:border-0 hover:bg-hover" onClick={() => navigate(`/roblox/${g.universeId}`)}>
                    <td className="px-5 py-2.5">
                      <div className="flex items-center gap-3">
                        <GameIcon g={g} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">{g.name}</div>
                          <div className="text-xs text-faint">{registered.find((r) => r.universeId === g.universeId)?.role === 'competitor' ? 'Watchlist' : 'Owned'}</div>
                        </div>
                      </div>
                    </td>
                    <td className="num px-3 py-2.5 text-right font-semibold">{formatNumber(g.playing)}</td>
                    <td className="num hidden px-3 py-2.5 text-right text-muted sm:table-cell">{formatNumber(g.peakToday)}</td>
                    <td className="num hidden px-3 py-2.5 text-right text-muted md:table-cell">{formatNumber(g.recordPeak)}</td>
                    <td className="num hidden px-3 py-2.5 text-right text-muted md:table-cell">{g.visitsDelta24h === null ? '—' : `+${formatNumber(g.visitsDelta24h, { compact: true })}`}</td>
                    <td className="num hidden px-3 py-2.5 text-right text-muted lg:table-cell">{formatPercent(appr, 0)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

export function GameIcon({ g, size = 36 }: { g: { name: string; iconUrl: string | null; universeId: number }; size?: number }) {
  const hue = (g.universeId * 47) % 360;
  return g.iconUrl ? (
    <img src={g.iconUrl} alt="" width={size} height={size} loading="lazy" className="shrink-0 rounded-lg ring-1 ring-line" style={{ width: size, height: size }} />
  ) : (
    <span className="flex shrink-0 items-center justify-center rounded-lg text-[13px] font-bold text-white ring-1 ring-white/10" style={{ width: size, height: size, background: `linear-gradient(135deg, hsl(${hue} 70% 58%), hsl(${(hue + 50) % 360} 70% 42%))` }}>
      {g.name.slice(0, 1)}
    </span>
  );
}

function BusinessChart() {
  const d = useDash();
  const r = rangeFor('30d', d.ref);
  const series = dailyRevenue(d.data.sales, d.data.bizExpenses, r);
  const has = series.some((p) => p.revenue !== 0);
  return (
    <Panel title="Business performance" subtitle="All businesses · last 30 days" icon={Briefcase} actions={<Link to="/business" className="text-xs font-medium text-muted hover:text-fg">Open</Link>}>
      {has ? (
        <AreaChart
          data={series}
          x={(p) => p.date}
          series={[
            { key: 'rev', label: 'Revenue', value: (p) => p.revenue, color: 'var(--z-info)' },
            { key: 'profit', label: 'Profit', value: (p) => p.profit, color: 'var(--z-pos)' },
          ]}
          formatY={(v) => formatAxisMoney(v, d.settings.currency)}
          formatX={(l) => formatDate(l, 'short')}
          formatTooltipX={(l) => formatDate(l, 'weekday')}
          sensitive
          zeroBased
          height={230}
        />
      ) : (
        <NeedsData icon={Briefcase} title="No sales recorded yet" body="Create a business and record sales to see daily revenue and profit." to="/business" />
      )}
    </Panel>
  );
}

function Deadlines() {
  const d = useDash();
  const items = [
    ...d.data.tasks.filter((t) => t.status !== 'done' && t.due).map((t) => ({ key: t.id, title: t.title, date: t.due!, kind: 'Task', to: '/tasks' })),
    ...d.data.milestones.filter((x) => !x.done && x.dueDate).map((x) => ({ key: x.id, title: x.title, date: x.dueDate!, kind: 'Milestone', to: `/projects/${x.projectId}` })),
    ...d.data.projects.filter((p) => p.status === 'active' && p.dueDate).map((p) => ({ key: p.id, title: p.name, date: p.dueDate!, kind: 'Project', to: `/projects/${p.id}` })),
    ...d.data.events.filter((e) => e.kind === 'deadline' && e.date >= d.ref).map((e) => ({ key: e.id, title: e.title, date: e.date, kind: 'Deadline', to: '/calendar' })),
  ]
    .filter((x) => diffDays(x.date, d.ref) <= 30)
    .sort((a, b) => a.date.localeCompare(b.date))
    .slice(0, 7);
  return (
    <Panel title="Upcoming deadlines" icon={Flame} padded={false}>
      {items.length === 0 ? (
        <NeedsData icon={Flame} title="No deadlines in the next 30 days" body="Tasks, milestones and project dates appear here." />
      ) : (
        <ul className="divide-y divide-line">
          {items.map((x) => {
            const days = diffDays(x.date, d.ref);
            return (
              <li key={x.key}>
                <Link to={x.to} className="flex items-center gap-3 px-4 py-2.5 hover:bg-hover sm:px-5">
                  <Badge tone={days < 0 ? 'neg' : days <= 2 ? 'warn' : 'neutral'}>{x.kind}</Badge>
                  <span className="min-w-0 flex-1 truncate text-[13.5px]">{x.title}</span>
                  <span className={cn('shrink-0 text-xs', days < 0 ? 'text-neg' : 'text-faint')}>{relativeDays(x.date, d.ref)}</span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function TasksToday() {
  const d = useDash();
  const tasks = sortTasks(d.data.tasks.filter((t) => t.status !== 'done' && (!t.due || t.due <= d.ref))).slice(0, 7);
  const toggle = (t: WithId<Task>) => completeTask(t);
  return (
    <Panel title="Today" subtitle="Due today, overdue and unscheduled" icon={CheckSquare} padded={false} actions={<button type="button" onClick={() => openQuickAdd('task')} className="text-xs font-medium text-muted hover:text-fg">+ Task</button>}>
      {tasks.length === 0 ? (
        <NeedsData icon={CheckSquare} title="Nothing due today" body="Enjoy the clear runway, or plan your next task." action={() => openQuickAdd('task')} />
      ) : (
        <ul className="divide-y divide-line">
          {tasks.map((t) => (
            <li key={t.id} className="flex items-center gap-3 px-4 py-2 sm:px-5">
              <button type="button" aria-label={`Complete ${t.title}`} onClick={() => toggle(t)} className="text-faint transition-colors hover:text-pos">
                <Circle size={17} />
              </button>
              <span className="min-w-0 flex-1 truncate text-[13.5px]">{t.title}</span>
              {t.priority === 'urgent' || t.priority === 'high' ? <Badge tone={t.priority === 'urgent' ? 'neg' : 'warn'}>{t.priority}</Badge> : null}
              {t.due && t.due < d.ref ? <span className="text-xs text-neg">{relativeDays(t.due, d.ref)}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function CalendarUpcoming() {
  const d = useDash();
  const events = d.data.events
    .filter((e) => e.date >= d.ref && diffDays(e.date, d.ref) <= 14)
    .sort((a, b) => a.date.localeCompare(b.date) || (a.startTime ?? '').localeCompare(b.startTime ?? ''))
    .slice(0, 6);
  return (
    <Panel title="Calendar" subtitle="Next 14 days" icon={CalendarDays} padded={false} actions={<Link to="/calendar" className="text-xs font-medium text-muted hover:text-fg">Open</Link>}>
      {events.length === 0 ? (
        <NeedsData icon={CalendarDays} title="No upcoming events" body="Add events or import an .ics calendar." to="/calendar" />
      ) : (
        <ul className="divide-y divide-line">
          {events.map((e) => (
            <li key={e.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
              <span className="w-[68px] shrink-0 text-xs text-faint">{relativeDays(e.date, d.ref)}</span>
              <span className="min-w-0 flex-1 truncate text-[13.5px]">{e.title}</span>
              <span className="num shrink-0 text-xs text-muted">{e.allDay || !e.startTime ? 'All day' : e.startTime}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Goals() {
  const d = useDash();
  const goals = d.data.goals.filter((g) => g.status === 'active').slice(0, 5);
  return (
    <Panel title="Goals" icon={Target} actions={<Link to="/goals" className="text-xs font-medium text-muted hover:text-fg">All goals</Link>}>
      {goals.length === 0 ? (
        <NeedsData icon={Target} title="No active goals" body="Set financial, business, Roblox, learning or personal goals with targets and dates." to="/goals" />
      ) : (
        <ul className="flex flex-col gap-4">
          {goals.map((g) => {
            const span = g.targetValue - (g.startValue ?? 0);
            const p = span ? (g.currentValue - (g.startValue ?? 0)) / span : 0;
            const fmt = (v: number) => (g.unit === '$' ? formatMoney(v * 100, { noCents: true, compact: true }) : `${formatNumber(v, { compact: true })}${g.unit === '%' ? '%' : ` ${g.unit}`}`);
            return (
              <li key={g.id}>
                <div className="mb-1.5 flex items-center justify-between gap-2 text-[13px]">
                  <span className="truncate font-medium">{g.title}</span>
                  <span className="num shrink-0 text-xs text-muted">{g.area === 'financial' || g.unit === '$' ? <Sensitive>{`${fmt(g.currentValue)} / ${fmt(g.targetValue)}`}</Sensitive> : `${fmt(g.currentValue)} / ${fmt(g.targetValue)}`}</span>
                </div>
                <Progress value={p} tone={p >= 1 ? 'pos' : 'accent'} />
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

function RecentActivity() {
  const d = useDash();
  const cols = ['transactions', 'tasks', 'notes', 'sales', 'projects', 'events', 'goals', 'assets'] as const;
  const labels: Record<string, string> = { transactions: 'Transaction', tasks: 'Task', notes: 'Note', sales: 'Sale', projects: 'Project', events: 'Event', goals: 'Goal', assets: 'Asset' };
  const items = cols
    .flatMap((c) => store.list<Record<string, unknown>>(c).map((r) => ({ c, r })))
    .sort((a, b) => (b.r._updatedAt as number) - (a.r._updatedAt as number))
    .slice(0, 7);
  void d;
  return (
    <Panel title="Recent activity" icon={Activity} padded={false}>
      {items.length === 0 ? (
        <NeedsData icon={Activity} title="No activity yet" body="Everything you add or edit shows up here." />
      ) : (
        <ul className="divide-y divide-line">
          {items.map(({ c, r }) => (
            <li key={`${c}-${r.id as string}`} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
              <Badge>{labels[c]}</Badge>
              <span className="min-w-0 flex-1 truncate text-[13.5px]">{String(r.title ?? r.name ?? r.payee ?? r.item ?? 'Untitled')}</span>
              <span className="shrink-0 text-xs text-faint">{relativeTime(r._updatedAt as number)}</span>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function HabitsToday() {
  const d = useDash();
  const habits = useCollection<Habit>('habits').filter((h) => h.active);
  const logs = useCollection<HabitLog>('habitLogs');
  const toggle = (h: WithId<Habit>) => {
    const existing = logs.find((l) => l.habitId === h.id && l.date === d.ref);
    if (existing) store.remove('habitLogs', existing.id);
    else store.create('habitLogs', { habitId: h.id, date: d.ref });
  };
  return (
    <Panel title="Habits" subtitle="Today" icon={Flame} padded={false} actions={<Link to="/habits" className="text-xs font-medium text-muted hover:text-fg">Open</Link>}>
      {habits.length === 0 ? (
        <NeedsData icon={Flame} title="No habits yet" body="Track daily or weekly habits and build streaks." to="/habits" />
      ) : (
        <ul className="divide-y divide-line">
          {habits.map((h) => {
            const st = habitStats(h, logs, d.ref);
            const scheduled = isScheduled(h, d.ref);
            return (
              <li key={h.id} className="flex items-center gap-3 px-4 py-2.5 sm:px-5">
                <button type="button" aria-pressed={st.doneToday} aria-label={`Mark ${h.name} done today`} onClick={() => toggle(h)} className={cn('flex h-6 w-6 items-center justify-center rounded-full ring-1 transition-colors', st.doneToday ? 'check-pop bg-pos text-[#06281c] shadow-[0_0_12px_-2px_var(--z-pos)] ring-pos' : 'ring-line-strong hover:ring-pos')}>
                  {st.doneToday ? <CheckCircle2 size={15} /> : null}
                </button>
                <span className={cn('min-w-0 flex-1 truncate text-[13.5px]', !scheduled && 'text-faint')}>{h.name}</span>
                <span className="flex items-center gap-1 text-xs text-muted">
                  <Flame size={12} className={st.current ? 'text-warn' : 'text-faint'} />
                  <span className="num">{st.current}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </Panel>
  );
}

// ── Registry ────────────────────────────────────────────────────────────────
export interface WidgetDef {
  type: string;
  title: string;
  group: 'Overview' | 'Money' | 'Business' | 'Roblox' | 'Work' | 'Personal';
  sizes: ('sm' | 'md' | 'lg' | 'xl')[];
  Component: () => ReactNode;
  sensitive?: boolean;
}

export const WIDGETS: WidgetDef[] = [
  { type: 'briefing', title: 'Daily briefing', group: 'Overview', sizes: ['md', 'lg', 'xl'], Component: Briefing },
  { type: 'alerts', title: 'Needs attention', group: 'Overview', sizes: ['md', 'lg'], Component: Alerts },
  { type: 'recent_activity', title: 'Recent activity', group: 'Overview', sizes: ['md', 'lg'], Component: RecentActivity },
  { type: 'net_worth', title: 'Net worth', group: 'Money', sizes: ['sm'], Component: NetWorthKpi, sensitive: true },
  { type: 'net_worth_growth', title: 'Net worth growth', group: 'Money', sizes: ['sm'], Component: NetWorthGrowthKpi, sensitive: true },
  { type: 'cash', title: 'Available cash', group: 'Money', sizes: ['sm'], Component: CashKpi, sensitive: true },
  { type: 'monthly_income', title: 'Income', group: 'Money', sizes: ['sm'], Component: IncomeKpi, sensitive: true },
  { type: 'monthly_expenses', title: 'Expenses', group: 'Money', sizes: ['sm'], Component: ExpensesKpi, sensitive: true },
  { type: 'monthly_profit', title: 'Net cash flow', group: 'Money', sizes: ['sm'], Component: ProfitKpi, sensitive: true },
  { type: 'savings_rate', title: 'Savings rate', group: 'Money', sizes: ['sm'], Component: SavingsRateKpi, sensitive: true },
  { type: 'debt', title: 'Outstanding debt', group: 'Money', sizes: ['sm'], Component: DebtKpi, sensitive: true },
  { type: 'investments_value', title: 'Investments', group: 'Money', sizes: ['sm'], Component: InvestmentsKpi, sensitive: true },
  { type: 'net_worth_chart', title: 'Net worth chart', group: 'Money', sizes: ['md', 'lg', 'xl'], Component: NetWorthChart, sensitive: true },
  { type: 'cashflow_chart', title: 'Cash flow chart', group: 'Money', sizes: ['md', 'lg', 'xl'], Component: CashflowChart, sensitive: true },
  { type: 'spending_categories', title: 'Spending by category', group: 'Money', sizes: ['md', 'lg'], Component: SpendingCategories, sensitive: true },
  { type: 'upcoming_bills', title: 'Upcoming bills', group: 'Money', sizes: ['md', 'lg'], Component: UpcomingBills, sensitive: true },
  { type: 'budgets', title: 'Budgets', group: 'Money', sizes: ['md', 'lg'], Component: Budgets, sensitive: true },
  { type: 'accounts', title: 'Accounts', group: 'Money', sizes: ['md', 'lg'], Component: AccountsWidget, sensitive: true },
  { type: 'allocation', title: 'Asset allocation', group: 'Money', sizes: ['md', 'lg'], Component: Allocation, sensitive: true },
  { type: 'live_prices', title: 'Live prices (crypto & stocks)', group: 'Money', sizes: ['md', 'lg'], Component: LivePrices },
  { type: 'biz_revenue_today', title: 'Business revenue today', group: 'Business', sizes: ['sm'], Component: BizRevenueTodayKpi, sensitive: true },
  { type: 'biz_profit', title: 'Business profit', group: 'Business', sizes: ['sm'], Component: BizProfitKpi, sensitive: true },
  { type: 'active_sales', title: 'Active sales', group: 'Business', sizes: ['sm'], Component: ActiveSalesKpi, sensitive: true },
  { type: 'business_chart', title: 'Business performance', group: 'Business', sizes: ['md', 'lg', 'xl'], Component: BusinessChart, sensitive: true },
  { type: 'roblox_ccu', title: 'Roblox playing now', group: 'Roblox', sizes: ['sm'], Component: RobloxCcuKpi },
  { type: 'roblox_peak', title: 'Roblox observed peak', group: 'Roblox', sizes: ['sm'], Component: RobloxPeakKpi },
  { type: 'roblox_revenue', title: 'Robux earned', group: 'Roblox', sizes: ['sm'], Component: RobloxRevenueKpi, sensitive: true },
  { type: 'roblox_games', title: 'Roblox games', group: 'Roblox', sizes: ['lg', 'xl'], Component: RobloxGames },
  { type: 'active_projects', title: 'Active projects', group: 'Work', sizes: ['sm'], Component: ActiveProjectsKpi },
  { type: 'open_tasks', title: 'Open tasks', group: 'Work', sizes: ['sm'], Component: OpenTasksKpi },
  { type: 'goal_progress', title: 'Goal progress', group: 'Work', sizes: ['sm'], Component: GoalProgressKpi },
  { type: 'deadlines', title: 'Upcoming deadlines', group: 'Work', sizes: ['md', 'lg'], Component: Deadlines },
  { type: 'tasks_today', title: 'Today’s tasks', group: 'Work', sizes: ['md', 'lg'], Component: TasksToday },
  { type: 'calendar_upcoming', title: 'Calendar', group: 'Personal', sizes: ['md', 'lg'], Component: CalendarUpcoming },
  { type: 'goals', title: 'Goals', group: 'Personal', sizes: ['md', 'lg'], Component: Goals },
  { type: 'habits_today', title: 'Habits', group: 'Personal', sizes: ['md', 'lg'], Component: HabitsToday },
];

export const WIDGET_MAP = new Map(WIDGETS.map((w) => [w.type, w]));
