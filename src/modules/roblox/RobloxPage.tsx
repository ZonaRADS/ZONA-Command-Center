import { useMemo, useState } from 'react';
import { Activity, BarChart3, Coins, Download, Gamepad2, Megaphone, Plus, RefreshCw, Search, Settings2, Trophy, Users } from 'lucide-react';
import type { RobloxGameStats } from '@shared/protocol';
import { formatDate, formatDateTime, relativeTime } from '@/lib/dates';
import { formatNumber, formatPercent } from '@/lib/money';
import { downloadText } from '@/lib/csv';
import { store, useCollection } from '@/data/store';
import { api, ApiError } from '@/data/api';
import { invalidate, useRobloxAvailability, useRobloxSummary, useNow } from '@/data/remote';
import { useSettings } from '@/data/settings';
import type { Campaign, RobloxFinance, RobloxGame, RobloxMetric } from '@/data/types';
import { DEVEX_MINIMUM_ROBUX, approval, freshness, robloxFinanceSummary, robuxToUsdMinor } from '@/domain/roblox';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { Badge, Button, EmptyState, Kpi, Money, Notice, PageHeader, Panel, Progress, Segmented, Stat, Tabs } from '@/components/ui/primitives';
import { Dialog, toast } from '@/components/ui/overlay';
import { Field, Input, NumberInput } from '@/components/ui/form';
import { navigate } from '@/app/router';
import { GameIcon } from '@/modules/dashboard/widgets';
import { ROBLOX_FIN_LABELS, campaignFields, robloxFinanceFields, robloxMetricFields } from '@/modules/schemas';
import { useTab } from '@/modules/common';

const TABS = ['overview', 'finances', 'metrics', 'campaigns', 'collector'] as const;
const LABELS = { overview: 'Games', finances: 'Robux & DevEx', metrics: 'Analytics', campaigns: 'Campaigns', collector: 'Data collection' };

export default function RobloxPage() {
  const [tab, setTab] = useTab(TABS, 'overview');
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader
        eyebrow="Build"
        title="Roblox studio"
        subtitle="Public experience stats collected by your backend every few minutes, plus Robux finances and analytics you record."
        actions={
          <Button variant="primary" icon={Plus} onClick={() => setAdding(true)}>
            Track game
          </Button>
        }
      >
        <Tabs value={tab} onChange={setTab} tabs={TABS.map((t) => ({ value: t, label: LABELS[t] }))} />
      </PageHeader>
      <div key={tab} className="animate-fade-in">
        {tab === 'overview' && <Games onAdd={() => setAdding(true)} />}
        {tab === 'finances' && <Finances />}
        {tab === 'metrics' && <Metrics />}
        {tab === 'campaigns' && <Campaigns />}
        {tab === 'collector' && <Collector />}
      </div>
      <AddGameDialog open={adding} onClose={() => setAdding(false)} />
    </>
  );
}

export function FreshBadge({ g, interval }: { g: Pick<RobloxGameStats, 'lastOkAt' | 'lastError'>; interval: number }) {
  useNow(30_000);
  const f = freshness(g.lastOkAt, interval);
  if (f === 'never') return <Badge tone="neutral">{g.lastError ? 'Error' : 'Waiting for first poll'}</Badge>;
  return (
    <Badge tone={f === 'fresh' ? 'pos' : f === 'stale' ? 'warn' : 'neg'} dot>
      {relativeTime(g.lastOkAt)}
    </Badge>
  );
}

function Games({ onAdd }: { onAdd: () => void }) {
  const avail = useRobloxAvailability();
  const games = useCollection<RobloxGame>('robloxGames');
  const { data, loading, error } = useRobloxSummary();
  const stats = new Map((data?.games ?? []).map((g) => [g.universeId, g]));
  const interval = data?.effectiveIntervalMinutes ?? 5;
  const owned = games.filter((g) => g.role === 'owned');
  const ownedStats = owned.map((g) => stats.get(g.universeId)).filter(Boolean) as RobloxGameStats[];
  const playing = ownedStats.reduce((s, g) => s + (g.playing ?? 0), 0);
  const peakToday = ownedStats.reduce((s, g) => s + (g.peakToday ?? 0), 0);
  const visits = ownedStats.reduce((s, g) => s + (g.visits ?? 0), 0);
  const visits24 = ownedStats.reduce((s, g) => s + (g.visitsDelta24h ?? 0), 0);
  const favorites = ownedStats.reduce((s, g) => s + (g.favorites ?? 0), 0);

  if (!games.length) {
    return <EmptyState icon={Gamepad2} title="Track your first experience" body="Paste a Roblox game URL or universe ID. Public stats (players, visits, favorites, votes) are collected by your backend on a schedule — even while your devices are off." action={<Button variant="primary" icon={Plus} onClick={onAdd}>Track game</Button>} />;
  }

  return (
    <div className="flex flex-col gap-4">
      {avail === 'unavailable' ? <Notice tone="warn">Live stats need the cloud backend (not reachable in this session). Your game list and finances still work.</Notice> : null}
      {error ? <Notice tone="warn">Couldn’t load live stats: {error}. Showing your saved list.</Notice> : null}
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi icon={Users} tone="pos" label="Playing now" value={loading && !data ? '…' : formatNumber(playing)} hint={`${owned.length} owned ${owned.length === 1 ? 'game' : 'games'}`} />
        <Kpi icon={Trophy} tone="accent" label="Observed peak today" value={formatNumber(peakToday)} hint={`Sampled every ~${interval} min — not Roblox’s exact peak`} />
        <Kpi icon={Activity} tone="info" label="Total visits" value={formatNumber(visits, { compact: true })} hint={visits24 ? `+${formatNumber(visits24)} in 24h` : 'Owned games'} />
        <Kpi icon={BarChart3} tone="warn" label="Favorites" value={formatNumber(favorites, { compact: true })} hint="Owned games" />
      </div>
      {(['owned', 'competitor'] as const).map((role) => {
        const list = games.filter((g) => g.role === role);
        if (!list.length) return null;
        return (
          <Panel key={role} title={role === 'owned' ? 'Your games' : 'Watched / competitor games'} padded={false}>
            <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Games">
              <table className="w-full text-[13px]">
                <thead className="text-left text-xs text-faint">
                  <tr className="border-b border-line">
                    <th className="px-4 py-2 font-medium sm:px-5">Experience</th>
                    <th className="px-2 py-2 text-right font-medium">Playing</th>
                    <th className="hidden px-2 py-2 text-right font-medium md:table-cell">Peak today*</th>
                    <th className="hidden px-2 py-2 text-right font-medium lg:table-cell">Visits</th>
                    <th className="hidden px-2 py-2 text-right font-medium lg:table-cell">Approval</th>
                    <th className="hidden px-4 py-2 text-right font-medium sm:table-cell sm:px-5">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {list.map((g) => {
                    const s = stats.get(g.universeId);
                    const appr = approval(s?.upVotes, s?.downVotes);
                    return (
                      <tr key={g.id} className="cursor-pointer hover:bg-hover" onClick={() => navigate(`/roblox/${g.universeId}`)}>
                        <td className="px-4 py-2.5 sm:px-5">
                          <div className="flex items-center gap-3">
                            <GameIcon g={{ name: s?.name ?? g.name, iconUrl: s?.iconUrl ?? g.iconUrl ?? null, universeId: g.universeId }} />
                            <div className="min-w-0">
                              <div className="truncate font-semibold">{s?.name ?? g.name}</div>
                              <div className="truncate text-xs text-faint">{s?.creatorName ?? `Universe ${g.universeId}`}{!g.tracking ? ' · paused' : ''}</div>
                            </div>
                          </div>
                        </td>
                        <td className="num px-2 py-2.5 text-right font-semibold">{s?.playing === null || s?.playing === undefined ? '—' : formatNumber(s.playing)}</td>
                        <td className="num hidden px-2 py-2.5 text-right text-muted md:table-cell">{formatNumber(s?.peakToday)}</td>
                        <td className="num hidden px-2 py-2.5 text-right text-muted lg:table-cell">{formatNumber(s?.visits, { compact: true })}</td>
                        <td className="num hidden px-2 py-2.5 text-right text-muted lg:table-cell">{appr === null ? '—' : formatPercent(appr, 0)}</td>
                        <td className="hidden px-4 py-2.5 text-right sm:table-cell sm:px-5">{s ? <FreshBadge g={s} interval={interval} /> : <Badge>{g.tracking ? 'Pending' : 'Paused'}</Badge>}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Panel>
        );
      })}
      <p className="text-xs text-faint">* Observed peaks are the highest player counts seen in samples taken every ~{interval} minutes. They can miss short spikes and are not Roblox’s official peak. Visits, favorites and votes come from Roblox’s public endpoints and may lag.</p>
    </div>
  );
}

function AddGameDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const avail = useRobloxAvailability();
  const games = useCollection<RobloxGame>('robloxGames');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<{ universeId: number; placeId: number | null; name: string; creatorName: string | null; iconUrl: string | null; playing: number | null } | null>(null);
  const [manualName, setManualName] = useState('');
  const [role, setRole] = useState<'owned' | 'competitor'>('owned');
  const [err, setErr] = useState('');
  const manualId = /^\d{1,15}$/.test(q.trim()) ? Number(q.trim()) : null;

  const reset = () => {
    setQ('');
    setFound(null);
    setErr('');
    setManualName('');
  };
  const lookup = async () => {
    setBusy(true);
    setErr('');
    setFound(null);
    try {
      setFound(await api.get(`/api/roblox/resolve?q=${encodeURIComponent(q.trim())}`, 15000));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message || 'Not found' : 'Lookup failed. Check your connection.');
    } finally {
      setBusy(false);
    }
  };
  const save = (g: { universeId: number; placeId: number | null; name: string; iconUrl: string | null }) => {
    if (games.some((x) => x.universeId === g.universeId)) {
      toast('Already tracked', { tone: 'info' });
      return;
    }
    store.create<RobloxGame>('robloxGames', { universeId: g.universeId, placeId: g.placeId, name: g.name, iconUrl: g.iconUrl, role, tracking: true });
    invalidate('roblox:');
    toast(`Tracking ${g.name}`, { tone: 'success', body: avail === 'cloud' ? 'The backend will include it in the next collection run.' : undefined });
    reset();
    onClose();
  };

  return (
    <Dialog
      open={open}
      onClose={() => {
        reset();
        onClose();
      }}
      title="Track a Roblox experience"
      size="md"
    >
      <div className="flex flex-col gap-4">
        <Field label="Game URL, place ID or universe ID" hint="e.g. https://www.roblox.com/games/1234567890/My-Game">
          <div className="flex gap-2">
            <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Paste a link or ID" onKeyDown={(e) => e.key === 'Enter' && avail === 'cloud' && q.trim() && void lookup()} autoFocus />
            {avail === 'cloud' ? (
              <Button icon={Search} loading={busy} disabled={!q.trim()} onClick={lookup}>
                Look up
              </Button>
            ) : null}
          </div>
        </Field>
        <Field label="Role">
          <Segmented value={role} onChange={setRole} options={[{ value: 'owned', label: 'My game' }, { value: 'competitor', label: 'Competitor / watch' }]} />
        </Field>
        {err ? <Notice tone="neg">{err}</Notice> : null}
        {found ? (
          <div className="flex items-center gap-3 rounded-lg border border-line bg-base p-3">
            <GameIcon g={found} size={44} />
            <div className="min-w-0 flex-1">
              <div className="truncate font-semibold">{found.name}</div>
              <div className="text-xs text-faint">
                {found.creatorName ?? 'Unknown creator'} · universe {found.universeId}
                {found.playing !== null ? ` · ${formatNumber(found.playing)} playing` : ''}
              </div>
            </div>
            <Button variant="primary" onClick={() => save(found)}>
              Track
            </Button>
          </div>
        ) : null}
        {avail !== 'cloud' ? (
          <div className="flex flex-col gap-3 rounded-lg border border-dashed border-line p-3">
            <p className="text-[12.5px] text-muted">Look-up needs the cloud backend. You can still add a game by its universe ID; live stats start once the backend is deployed.</p>
            <Field label="Name">
              <Input value={manualName} onChange={(e) => setManualName(e.target.value)} placeholder="Game name" />
            </Field>
            <Button disabled={!manualId || !manualName.trim()} onClick={() => manualId && save({ universeId: manualId, placeId: null, name: manualName.trim(), iconUrl: null })}>
              Add by universe ID
            </Button>
          </div>
        ) : null}
        <p className="text-xs text-faint">ZONA never asks for your Roblox password or cookies. Public stats need no login; private analytics use an Open Cloud API key stored only on your backend.</p>
      </div>
    </Dialog>
  );
}

function Finances() {
  const settings = useSettings();
  const entries = useCollection<RobloxFinance>('robloxFinance');
  const games = useCollection<RobloxGame>('robloxGames');
  const [rate, setRate] = useState<'standard' | 'plus'>('standard');
  const r = rate === 'standard' ? settings.devexRate : settings.devex18PlusRate;
  const sum = useMemo(() => robloxFinanceSummary(entries, r), [entries, r]);
  const [calc, setCalc] = useState<number | null>(100000);
  const gameName = (id?: number) => (id ? (games.find((g) => g.universeId === id)?.name ?? `Universe ${id}`) : 'Studio-wide');

  const columns: Column<RobloxFinance>[] = [
    { key: 'date', label: 'Date', render: (e) => <span className="text-muted">{formatDate(e.date, 'short')}</span>, sortValue: (e) => e.date },
    { key: 'kind', label: 'Type', render: (e) => <Badge tone={e.kind === 'earned' ? 'pos' : e.kind === 'pending' ? 'info' : e.kind === 'devex_cashout' ? 'accent' : 'warn'}>{ROBLOX_FIN_LABELS[e.kind]}</Badge> },
    { key: 'game', label: 'Game', render: (e) => <span className="text-muted">{gameName(e.universeId)}</span>, hideOnMobile: true, csv: (e) => gameName(e.universeId) },
    { key: 'robux', label: 'Robux', align: 'right', render: (e) => <span className="num">R$ {formatNumber(e.robux)}</span> },
    { key: 'usd', label: 'USD', align: 'right', render: (e) => <Money value={e.usd} className="text-muted" />, hideOnMobile: true },
  ];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-[13px] text-muted">Robux figures are what you record from the Creator Hub. USD values are estimates unless they come from an actual DevEx cash-out.</p>
        <Segmented value={rate} onChange={setRate} options={[{ value: 'standard', label: `Standard $${settings.devexRate}` }, { value: 'plus', label: `18+ $${settings.devex18PlusRate}` }]} />
      </div>
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi icon={Coins} tone="pos" label="Earned Robux" value={`R$ ${formatNumber(sum.earned, { compact: true })}`} hint={sum.pending ? `R$ ${formatNumber(sum.pending)} pending` : 'All time'} />
        <Kpi label="Eligible balance" value={`R$ ${formatNumber(sum.eligibleBalance, { compact: true })}`} hint={sum.devexEligible ? 'Meets DevEx minimum' : `${formatNumber(Math.max(0, DEVEX_MINIMUM_ROBUX - sum.eligibleBalance))} to the ${formatNumber(DEVEX_MINIMUM_ROBUX)} minimum`} />
        <Kpi label="Estimated DevEx value" value={<Money value={sum.estimatedValue} noCents />} estimated hint="Eligible balance × rate" />
        <Kpi label="Cashed out (actual)" value={<Money value={sum.realizedUsd} noCents />} hint={`Costs ${new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(sum.usdCosts / 100)} USD`} />
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <Panel title="DevEx progress" className="lg:col-span-1">
          <Progress value={Math.min(1, sum.eligibleBalance / DEVEX_MINIMUM_ROBUX)} tone={sum.devexEligible ? 'pos' : 'accent'} height={8} />
          <div className="mt-3 grid grid-cols-2 gap-3">
            <Stat label="Spent (ads, payments)" value={`R$ ${formatNumber(sum.spentRobux)}`} />
            <Stat label="Net Robux" value={`R$ ${formatNumber(sum.netRobux)}`} />
            <Stat label="Profit estimate" value={<Money value={sum.profitEstimate} noCents />} hint="Cashed out + est. value − USD costs" />
          </div>
        </Panel>
        <Panel title="DevEx calculator" className="lg:col-span-2">
          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Robux">
              <NumberInput value={calc} onChange={setCalc} min={0} step={1000} />
            </Field>
            <Stat label={`At standard ($${settings.devexRate})`} value={<Money value={robuxToUsdMinor(calc ?? 0, settings.devexRate)} />} />
            <Stat label={`At 18+ ($${settings.devex18PlusRate})`} value={<Money value={robuxToUsdMinor(calc ?? 0, settings.devex18PlusRate)} />} />
          </div>
          <p className="mt-3 text-xs text-faint">Rates are editable in Settings. As of the last check (Sept 2025 change), standard DevEx is $0.0038 per earned Robux; Robux earned before Sept 5, 2025 may convert at $0.0035. Verify current terms on Roblox’s DevEx page before cashing out.</p>
        </Panel>
      </div>
      <CollectionView<RobloxFinance>
        collection="robloxFinance"
        title="Robux entry"
        plural="Robux ledger"
        fields={robloxFinanceFields}
        columns={columns}
        defaultSort={{ key: 'date', dir: 'desc' }}
        filters={[{ key: 'kind', label: 'Types', options: Object.entries(ROBLOX_FIN_LABELS).map(([value, label]) => ({ value, label })), get: (e) => e.kind }]}
        mobileRow={(e) => ({ title: ROBLOX_FIN_LABELS[e.kind], subtitle: `${formatDate(e.date, 'short')} · ${gameName(e.universeId)}`, right: <span className="num">R$ {formatNumber(e.robux)}</span> })}
        emptyIcon={Coins}
        emptyBody="Record earned and pending Robux, ad spend, developer payments, commissions and DevEx cash-outs. These are manual entries — ZONA can’t read your Robux balance."
      />
    </div>
  );
}

function Metrics() {
  const games = useCollection<RobloxGame>('robloxGames');
  const gameName = (id: number) => games.find((g) => g.universeId === id)?.name ?? `Universe ${id}`;
  const columns: Column<RobloxMetric>[] = [
    { key: 'date', label: 'Date', render: (m) => <span className="text-muted">{formatDate(m.date, 'short')}</span>, sortValue: (m) => m.date },
    { key: 'game', label: 'Game', render: (m) => gameName(m.universeId), csv: (m) => gameName(m.universeId) },
    { key: 'dau', label: 'DAU', align: 'right', render: (m) => formatNumber(m.dau) },
    { key: 'revenueRobux', label: 'Revenue', align: 'right', render: (m) => (m.revenueRobux !== undefined ? `R$ ${formatNumber(m.revenueRobux)}` : '—'), hideOnMobile: true },
    { key: 'd1Retention', label: 'D1', align: 'right', render: (m) => formatPercent(m.d1Retention, 1), hideOnMobile: true },
    { key: 'd7Retention', label: 'D7', align: 'right', render: (m) => formatPercent(m.d7Retention, 1), hideOnMobile: true },
    { key: 'source', label: 'Source', render: (m) => <Badge>{m.source === 'open_cloud' ? 'Open Cloud' : m.source}</Badge>, hideOnMobile: true },
  ];
  return (
    <div className="flex flex-col gap-4">
      <Notice tone="info" icon={BarChart3}>
        DAU, retention, revenue and session length are private analytics. Enter them from the Creator Hub, import a CSV, or connect an Open Cloud API key (scope universe.analytics:read) on your backend and fetch them from a game’s page. Values here are labeled with their source.
      </Notice>
      <CollectionView<RobloxMetric>
        collection="robloxMetrics"
        title="Analytics entry"
        plural="Analytics entries"
        fields={robloxMetricFields}
        columns={columns}
        defaultSort={{ key: 'date', dir: 'desc' }}
        filters={[{ key: 'g', label: 'Games', options: games.map((g) => ({ value: String(g.universeId), label: g.name })), get: (m) => String(m.universeId) }]}
        mobileRow={(m) => ({ title: gameName(m.universeId), subtitle: formatDate(m.date, 'short'), right: m.dau !== undefined ? `${formatNumber(m.dau)} DAU` : '' })}
        emptyIcon={BarChart3}
        emptyBody="Daily analytics per game. Charts on each game’s page use these entries."
      />
    </div>
  );
}

function Campaigns() {
  const games = useCollection<RobloxGame>('robloxGames');
  const columns: Column<Campaign>[] = [
    { key: 'name', label: 'Campaign', render: (c) => <div><div className="font-medium">{c.name}</div><div className="text-xs text-faint">{c.channel}{c.universeId ? ` · ${games.find((g) => g.universeId === c.universeId)?.name ?? c.universeId}` : ''}</div></div> },
    { key: 'status', label: 'Status', render: (c) => <Badge tone={c.status === 'running' ? 'pos' : c.status === 'planned' ? 'info' : 'neutral'}>{c.status}</Badge> },
    { key: 'startDate', label: 'Dates', render: (c) => <span className="text-muted">{formatDate(c.startDate, 'short')}{c.endDate ? ` – ${formatDate(c.endDate, 'short')}` : ''}</span>, sortValue: (c) => c.startDate, hideOnMobile: true },
    { key: 'budgetRobux', label: 'Budget', align: 'right', render: (c) => (c.budgetRobux ? `R$ ${formatNumber(c.budgetRobux)}` : <Money value={c.spendUsd} />) },
  ];
  return (
    <CollectionView<Campaign>
      collection="campaigns"
      title="Campaign"
      plural="Campaigns"
      fields={campaignFields}
      columns={columns}
      defaultSort={{ key: 'startDate', dir: 'desc' }}
      search={(c) => `${c.name} ${c.channel} ${c.result ?? ''}`}
      mobileRow={(c) => ({ title: c.name, subtitle: `${c.channel} · ${c.status}`, right: c.budgetRobux ? `R$ ${formatNumber(c.budgetRobux)}` : '' })}
      emptyIcon={Megaphone}
      emptyBody="Plan and review sponsored placements, ads and social campaigns with budget and results."
    />
  );
}

function Collector() {
  const avail = useRobloxAvailability();
  const { data, reload } = useRobloxSummary();
  const games = useCollection<RobloxGame>('robloxGames');
  const [interval, setIntervalMin] = useState<number | null>(null);
  const [busy, setBusy] = useState<'' | 'refresh' | 'save' | 'export'>('');
  const tracked = games.filter((g) => g.tracking).length;
  const cloud = avail === 'cloud';

  const refresh = async () => {
    setBusy('refresh');
    try {
      const r = await api.post<{ polled: number; ok: number }>('/api/roblox/refresh');
      toast(`Collected ${r.ok} of ${r.polled} games`, { tone: 'success' });
      invalidate('roblox:');
      reload();
    } catch (e) {
      toast('Refresh failed', { tone: 'error', body: e instanceof ApiError ? e.message : 'Network error' });
    }
    setBusy('');
  };
  const saveInterval = async () => {
    if (!interval) return;
    setBusy('save');
    try {
      await api.post('/api/roblox/settings', { intervalMinutes: interval });
      toast('Collection interval saved', { tone: 'success' });
      invalidate('roblox:');
      reload();
    } catch (e) {
      toast('Could not save', { tone: 'error', body: e instanceof ApiError ? e.message : 'Network error' });
    }
    setBusy('');
  };
  const exportData = async () => {
    setBusy('export');
    try {
      const d = await api.get<unknown>('/api/roblox/export', 30000);
      downloadText(`zona-roblox-history-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(d, null, 2), 'application/json');
    } catch {
      toast('Export failed', { tone: 'error' });
    }
    setBusy('');
  };

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Panel title="Collection schedule" icon={Settings2}>
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Tracked games" value={`${tracked} / 50`} />
            <Stat label="Requested interval" value={data ? `${data.intervalMinutes} min` : '—'} />
            <Stat label="Effective interval" value={data ? `${data.effectiveIntervalMinutes} min` : '—'} hint="Auto-raised to stay within free D1 write limits" />
          </div>
          <Field label="Interval (minutes, 5–1440)">
            <div className="flex gap-2">
              <NumberInput value={interval ?? data?.intervalMinutes ?? 5} onChange={setIntervalMin} min={5} max={1440} disabled={!cloud} />
              <Button loading={busy === 'save'} disabled={!cloud || !interval} onClick={saveInterval}>
                Save
              </Button>
            </div>
          </Field>
          <div className="flex flex-wrap gap-2">
            <Button icon={RefreshCw} loading={busy === 'refresh'} disabled={!cloud} onClick={refresh}>
              Collect now
            </Button>
            <Button icon={Download} loading={busy === 'export'} disabled={!cloud} onClick={exportData}>
              Export history (JSON)
            </Button>
          </div>
          {!cloud ? <Notice tone="warn">These controls need the deployed Cloudflare backend.</Notice> : null}
          {data ? <p className="text-xs text-faint">Server time {formatDateTime(data.serverTime)}.</p> : null}
        </div>
      </Panel>
      <Panel title="How collection works">
        <ul className="flex list-disc flex-col gap-2 pl-4 text-[13px] text-muted">
          <li>A Cloudflare Cron Trigger runs every 5 minutes and polls Roblox’s public game, vote and thumbnail endpoints for tracked games — no login, no cookies.</li>
          <li>Raw samples are kept 14 days, hourly rollups 120 days, and daily rollups (peak, average, visits) forever.</li>
          <li>Peaks are observed maximums of these samples. Short spikes between samples can be missed, so they are labeled “observed”.</li>
          <li>Failures retry with backoff and a game that keeps failing is polled less often (up to every 6 hours) until it recovers.</li>
          <li>Private analytics (DAU, retention, revenue) require an Open Cloud API key set as a backend secret; the key never reaches the browser.</li>
        </ul>
      </Panel>
    </div>
  );
}
