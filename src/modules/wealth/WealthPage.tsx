import { useMemo, useState } from 'react';
import { Camera, Car, Flag, Landmark, Scale, ShieldCheck, TrendingDown, TrendingUp, Wallet } from 'lucide-react';
import { addMonths, formatDate, today } from '@/lib/dates';
import { formatPercent, pctChange } from '@/lib/money';
import { store, useCollection } from '@/data/store';
import { useSettings } from '@/data/settings';
import type { Account, Asset, Holding, InvestmentTx, NetWorthSnapshot, Transaction } from '@/data/types';
import { ASSET_GROUPS, computeNetWorth, milestoneProgress, snapshotFrom } from '@/domain/wealth';
import { AreaChart, BarList, Donut, SERIES_COLORS } from '@/components/charts';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { Badge, Button, EmptyState, Kpi, Money, PageHeader, Panel, Progress, Segmented, Tabs } from '@/components/ui/primitives';
import { toast } from '@/components/ui/overlay';
import { assetFields, ASSET_CLASS_LABELS } from '@/modules/schemas';
import { useFmt, useTab } from '@/modules/common';
import type { FieldDef } from '@/components/crud/fields';
import { dateDefault } from '@/components/crud/fields';
import { Calculators } from './Calculators';

const TABS = ['overview', 'assets', 'history', 'calculators'] as const;
const LABELS = { overview: 'Overview', assets: 'Assets & possessions', history: 'Snapshots', calculators: 'Calculators' };

export function useNetWorth(asOf?: string) {
  const accounts = useCollection<Account>('accounts');
  const transactions = useCollection<Transaction>('transactions');
  const assets = useCollection<Asset>('assets');
  const holdings = useCollection<Holding>('holdings');
  const investmentTx = useCollection<InvestmentTx>('investmentTx');
  return useMemo(() => computeNetWorth({ accounts, transactions, assets, holdings, investmentTx, asOf }), [accounts, transactions, assets, holdings, investmentTx, asOf]);
}

export default function WealthPage() {
  const [tab, setTab] = useTab(TABS, 'overview');
  return (
    <>
      <PageHeader eyebrow="Money" title="Net worth" subtitle="Everything you own minus everything you owe — computed from your accounts, holdings and assets without double counting.">
        <Tabs value={tab} onChange={setTab} tabs={TABS.map((t) => ({ value: t, label: LABELS[t] }))} />
      </PageHeader>
      <div key={tab} className="animate-fade-in">
        {tab === 'overview' && <Overview />}
        {tab === 'assets' && <AssetsTab />}
        {tab === 'history' && <HistoryTab />}
        {tab === 'calculators' && <Calculators />}
      </div>
    </>
  );
}

function Overview() {
  const settings = useSettings();
  const nw = useNetWorth();
  const fmt = useFmt();
  const snapshots = useCollection<NetWorthSnapshot>('netWorthSnapshots');
  const [span, setSpan] = useState<'12m' | '36m' | 'all'>('12m');
  const ref = today(settings.timeZone);
  const sorted = useMemo(() => [...snapshots].sort((a, b) => a.date.localeCompare(b.date)), [snapshots]);
  const from = span === 'all' ? '0000' : addMonths(ref, span === '12m' ? -12 : -36);
  const series = [...sorted.filter((s) => s.date >= from && s.date < ref), { date: ref, netWorth: nw.netWorth, assets: nw.assets, liabilities: nw.liabilities }];
  const monthAgo = [...sorted].reverse().find((s) => s.date <= addMonths(ref, -1));
  const yearAgo = [...sorted].reverse().find((s) => s.date <= addMonths(ref, -12));
  const ms = milestoneProgress(nw.netWorth, settings.netWorthMilestones);
  const hasData = nw.assets !== 0 || nw.liabilities !== 0;

  const groups = Object.entries(nw.byGroup)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1])
    .map(([label, value], i) => ({ label, value, color: SERIES_COLORS[i % SERIES_COLORS.length] }));
  const debts = Object.entries(nw.liabilityByGroup)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);

  const snapshotNow = () => {
    store.create('netWorthSnapshots', snapshotFrom(nw, ref, 'manual'));
    toast('Snapshot saved', { tone: 'success', body: `Net worth ${fmt.money(nw.netWorth)} on ${formatDate(ref, 'short')}.` });
  };

  if (!hasData) {
    return <EmptyState icon={Landmark} title="Nothing to total yet" body="Net worth is calculated from your accounts (Finance), investment holdings and assets such as vehicles or computers. Add any of them to see your net worth." />;
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi icon={Landmark} tone="accent" label="Net worth" value={<Money value={nw.netWorth} noCents />} delta={monthAgo ? pctChange(nw.netWorth, monthAgo.netWorth) : undefined} hint={monthAgo ? `vs ${formatDate(monthAgo.date, 'short')}` : 'No earlier snapshot'} />
        <Kpi icon={TrendingUp} tone="pos" label="Total assets" value={<Money value={nw.assets} noCents />} hint={yearAgo ? <>1y change <Money value={nw.assets - yearAgo.assets} sign noCents /></> : undefined} />
        <Kpi icon={TrendingDown} tone="neg" label="Total liabilities" value={<Money value={nw.liabilities} noCents />} hint={nw.debtToAsset !== null ? `Debt-to-asset ${formatPercent(nw.debtToAsset, 0)}` : undefined} />
        <Kpi icon={Wallet} tone="info" label="Liquid net worth" value={<Money value={nw.liquid} noCents />} hint="Cash minus credit-card debt" />
      </div>

      <Panel
        title="Net worth over time"
        subtitle="Monthly snapshots + live value today"
        icon={Scale}
        actions={
          <div className="flex items-center gap-2">
            <Segmented size="xs" value={span} onChange={setSpan} options={[{ value: '12m', label: '1Y' }, { value: '36m', label: '3Y' }, { value: 'all', label: 'All' }]} />
            <Button size="sm" icon={Camera} onClick={snapshotNow}>
              Snapshot
            </Button>
          </div>
        }
      >
        <AreaChart
          sensitive
          data={series}
          x={(p) => p.date}
          series={[
            { key: 'nw', label: 'Net worth', value: (p) => p.netWorth, color: 'var(--z-accent)', area: true },
            { key: 'assets', label: 'Assets', value: (p) => p.assets, color: 'var(--z-info)', dashed: true },
            { key: 'liab', label: 'Liabilities', value: (p) => p.liabilities, color: 'var(--z-neg)', dashed: true },
          ]}
          formatY={fmt.axis}
          formatX={(l) => formatDate(l, 'month')}
          formatTooltipX={(l) => formatDate(l)}
          height={260}
        />
        {yearAgo ? (
          <p className="mt-3 text-xs text-faint">
            12-month change: <Money value={nw.netWorth - yearAgo.netWorth} sign noCents colored /> ({formatPercent(pctChange(nw.netWorth, yearAgo.netWorth), 1, true)}). One automatic snapshot is kept per month; historical points use the values recorded at the time.
          </p>
        ) : (
          <p className="mt-3 text-xs text-faint">ZONA saves one automatic snapshot per month so growth can be charted over time.</p>
        )}
      </Panel>

      <div className="grid gap-4 xl:grid-cols-3">
        <Panel title="Asset allocation" icon={ShieldCheck}>
          {groups.length ? (
            <div className="flex flex-col items-center gap-4">
              <Donut sensitive data={groups} center={<Money value={nw.assets} noCents compact className="text-lg font-semibold" />} />
              <BarList sensitive items={groups} format={(v) => fmt.money(v)} />
            </div>
          ) : (
            <EmptyState compact title="No assets" />
          )}
        </Panel>
        <Panel title="Liabilities" icon={TrendingDown}>
          {debts.length ? <BarList sensitive items={debts.map(([label, value]) => ({ label, value, color: 'var(--z-neg)' }))} format={(v) => fmt.money(v)} /> : <EmptyState compact title="No debt recorded" body="Credit cards and loans from Finance appear here." />}
        </Panel>
        <Panel title="Milestones" icon={Flag}>
          {ms.next ? (
            <div className="flex flex-col gap-3">
              <div>
                <div className="mb-1 flex justify-between text-[13px]">
                  <span className="text-muted">Next milestone</span>
                  <Money value={ms.next.target} noCents className="font-semibold" />
                </div>
                <Progress value={ms.next.progress} tone="accent" height={8} />
                <div className="mt-1 text-xs text-faint">
                  <Money value={ms.next.target - nw.netWorth} noCents /> to go
                </div>
              </div>
              {ms.reached.length ? (
                <div className="flex flex-wrap gap-1.5">
                  {ms.reached.map((m) => (
                    <Badge key={m} tone="pos">
                      <Money value={m} noCents compact />
                    </Badge>
                  ))}
                </div>
              ) : null}
            </div>
          ) : settings.netWorthMilestones.length ? (
            <p className="text-[13px] text-pos">Every milestone reached.</p>
          ) : (
            <p className="text-[13px] text-muted">Set milestones in Settings → General.</p>
          )}
        </Panel>
      </div>
    </div>
  );
}

/** Keeps a valuation history so historical net worth uses the value at the time. */
function withValuationHistory(data: Record<string, unknown>, existing?: Record<string, unknown>) {
  const hist = ((existing?.valuationHistory as Asset['valuationHistory']) ?? []).slice(-120);
  const date = (data.valuationDate as string) ?? today();
  const value = data.value as number;
  const prev = hist.at(-1);
  if (!prev || prev.date !== date || prev.value !== value) {
    const next = hist.filter((h) => h.date !== date);
    next.push({ date, value });
    return { ...data, valuationHistory: next.sort((a, b) => a.date.localeCompare(b.date)) };
  }
  return { ...data, valuationHistory: hist };
}

function AssetsTab() {
  const assets = useCollection<Asset>('assets');
  const owned = assets.filter((a) => a.status === 'owned' && a.includeInNetWorth);
  const total = owned.reduce((s, a) => s + a.value, 0);
  const cost = owned.reduce((s, a) => s + (a.purchasePrice ?? 0), 0);
  const columns: Column<Asset>[] = [
    {
      key: 'name',
      label: 'Asset',
      render: (a) => (
        <div className="min-w-0">
          <div className="truncate font-medium">{a.name}</div>
          <div className="truncate text-xs text-faint">{ASSET_CLASS_LABELS[a.assetClass]}{a.serial ? ` · ${a.serial}` : ''}</div>
        </div>
      ),
      sortValue: (a) => a.name.toLowerCase(),
    },
    { key: 'status', label: 'Status', render: (a) => <Badge tone={a.status === 'owned' ? 'pos' : a.status === 'planned' ? 'info' : 'neutral'}>{a.status === 'owned' ? 'Owned' : a.status === 'planned' ? 'Planned' : 'Sold'}</Badge>, hideOnMobile: true },
    { key: 'valuationDate', label: 'Valued', render: (a) => <span className="text-muted">{formatDate(a.valuationDate, 'short')} · {a.valuationMethod}</span>, hideOnMobile: true },
    { key: 'purchasePrice', label: 'Paid', align: 'right', render: (a) => <Money value={a.purchasePrice} className="text-muted" />, hideOnMobile: true },
    { key: 'value', label: 'Value', align: 'right', render: (a) => <Money value={a.value} /> },
  ];
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-3">
        <Kpi icon={Car} label="Owned assets" value={<Money value={total} noCents />} hint={`${owned.length} counted in net worth`} />
        <Kpi label="Purchase cost" value={<Money value={cost} noCents />} hint={cost ? <>Change <Money value={total - cost} sign noCents /></> : 'Add purchase prices to compare'} />
        <Kpi label="Planned purchases" value={<Money value={assets.filter((a) => a.status === 'planned').reduce((s, a) => s + a.value, 0)} noCents />} hint="Not included in net worth" className="col-span-2 xl:col-span-1" />
      </div>
      <CollectionView<Asset>
        collection="assets"
        title="Asset"
        plural="Assets"
        fields={assetFields}
        columns={columns}
        defaultSort={{ key: 'value', dir: 'desc' }}
        search={(a) => `${a.name} ${a.serial ?? ''} ${a.notes ?? ''}`}
        filters={[
          { key: 'cls', label: 'Classes', options: Object.entries(ASSET_CLASS_LABELS).map(([value, label]) => ({ value, label })), get: (a) => a.assetClass },
          { key: 'status', label: 'Statuses', options: [{ value: 'owned', label: 'Owned' }, { value: 'planned', label: 'Planned' }, { value: 'sold', label: 'Sold' }], get: (a) => a.status },
        ]}
        mobileRow={(a) => ({ title: a.name, subtitle: `${ASSET_CLASS_LABELS[a.assetClass]} · ${a.status}`, right: <Money value={a.value} /> })}
        emptyIcon={Car}
        emptyBody="Track vehicles, computers and components, electronics, property, collectibles and business ownership. Each value update is kept as history."
        dialog={{ beforeSave: withValuationHistory }}
      />
      <p className="text-xs text-faint">Investment holdings and bank/loan balances are counted from Investments and Finance — don’t add them here as well. Group names in net worth: {[...new Set(Object.values(ASSET_GROUPS))].join(', ')}.</p>
    </div>
  );
}

const snapshotFields: FieldDef[] = [
  { key: 'date', label: 'Date', type: 'date', required: true, default: dateDefault },
  { key: 'assets', label: 'Total assets', type: 'money', required: true },
  { key: 'liabilities', label: 'Total liabilities', type: 'money', required: true, default: 0 },
  { key: 'liquid', label: 'Liquid net worth', type: 'money', allowNegative: true, default: 0 },
];

function HistoryTab() {
  const columns: Column<NetWorthSnapshot>[] = [
    { key: 'date', label: 'Date', render: (s) => formatDate(s.date), sortValue: (s) => s.date },
    { key: 'source', label: 'Source', render: (s) => <Badge tone={s.source === 'auto' ? 'neutral' : 'accent'}>{s.source === 'auto' ? 'Automatic' : 'Manual'}</Badge>, hideOnMobile: true },
    { key: 'assets', label: 'Assets', align: 'right', render: (s) => <Money value={s.assets} noCents />, hideOnMobile: true },
    { key: 'liabilities', label: 'Liabilities', align: 'right', render: (s) => <Money value={s.liabilities} noCents />, hideOnMobile: true },
    { key: 'netWorth', label: 'Net worth', align: 'right', render: (s) => <Money value={s.netWorth} noCents className="font-semibold" /> },
  ];
  return (
    <CollectionView<NetWorthSnapshot>
      collection="netWorthSnapshots"
      title="Snapshot"
      plural="Snapshots"
      fields={snapshotFields}
      columns={columns}
      defaultSort={{ key: 'date', dir: 'desc' }}
      mobileRow={(s) => ({ title: formatDate(s.date), subtitle: s.source === 'auto' ? 'Automatic' : 'Manual', right: <Money value={s.netWorth} noCents /> })}
      emptyIcon={Camera}
      emptyBody="Snapshots record your net worth at a point in time. One is saved automatically each month; you can also add past values manually to backfill history."
      dialog={{
        beforeSave: (d, existing) => ({
          ...d,
          netWorth: (d.assets as number) - (d.liabilities as number),
          source: existing?.source ?? 'manual',
          breakdown: existing?.breakdown ?? {},
        }),
      }}
    />
  );
}

