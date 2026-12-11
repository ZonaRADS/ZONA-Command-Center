import { useMemo, useState } from 'react';
import { ArrowLeft, BarChart3, CloudDownload, ExternalLink, Heart, Pause, Play, ThumbsUp, Trash2, Trophy, Users, Eye } from 'lucide-react';
import { formatDate, formatDateTime } from '@/lib/dates';
import { formatNumber, formatPercent } from '@/lib/money';
import { store, useCollection } from '@/data/store';
import { api, ApiError } from '@/data/api';
import { invalidate, useRobloxAvailability, useRobloxHistory, useRobloxSummary } from '@/data/remote';
import { useSettings } from '@/data/settings';
import type { Project, RobloxFinance, RobloxGame, RobloxMetric } from '@/data/types';
import { approval, robloxFinanceSummary } from '@/domain/roblox';
import { AreaChart } from '@/components/charts';
import { Badge, Button, EmptyState, Kpi, Money, Notice, Panel, Segmented, Stat } from '@/components/ui/primitives';
import { confirm, toast } from '@/components/ui/overlay';
import { Field, Select, Textarea } from '@/components/ui/form';
import { Link, navigate } from '@/app/router';
import { GameIcon } from '@/modules/dashboard/widgets';
import { FreshBadge } from './RobloxPage';

const RANGES = ['24h', '3d', '7d', '30d', '90d', '1y', 'all'] as const;
type Range = (typeof RANGES)[number];

const OC_METRICS = [
  ['DailyActiveUsers', 'Daily active users'],
  ['DailyRevenue', 'Daily revenue (Robux)'],
  ['ForwardD1Retention', 'D1 retention'],
  ['ForwardD7Retention', 'D7 retention'],
  ['AverageSessionLengthMinutes', 'Avg session length'],
  ['PayingUsersCVR', 'Payer conversion'],
  ['PeakConcurrentPlayers', 'Peak concurrent (Roblox-recorded)'],
] as const;

export default function GamePage({ params }: { params: Record<string, string> }) {
  const universeId = Number(params.universeId);
  const settings = useSettings();
  const avail = useRobloxAvailability();
  const games = useCollection<RobloxGame>('robloxGames');
  const game = games.find((g) => g.universeId === universeId);
  const { data } = useRobloxSummary();
  const s = data?.games.find((g) => g.universeId === universeId);
  const interval = data?.effectiveIntervalMinutes ?? 5;
  const [range, setRange] = useState<Range>('24h');
  const history = useRobloxHistory(Number.isSafeInteger(universeId) ? universeId : null, range);
  const metrics = useCollection<RobloxMetric>('robloxMetrics').filter((m) => m.universeId === universeId).sort((a, b) => a.date.localeCompare(b.date));
  const finance = useCollection<RobloxFinance>('robloxFinance').filter((f) => f.universeId === universeId);
  const fin = useMemo(() => robloxFinanceSummary(finance, settings.devexRate), [finance, settings.devexRate]);
  const projects = useCollection<Project>('projects');

  if (!game && !s) {
    return <EmptyState icon={BarChart3} title="Game not tracked" body="This experience isn’t in your tracked list." action={<Button onClick={() => navigate('/roblox')}>Back to Roblox studio</Button>} />;
  }
  const name = s?.name ?? game?.name ?? `Universe ${universeId}`;
  const placeId = s?.placeId ?? game?.placeId ?? null;
  const appr = approval(s?.upVotes, s?.downVotes);
  const points = history.data?.points ?? [];
  const fmtT = (t: number) => (range === '24h' || range === '3d' ? new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: range === '24h' ? '2-digit' : undefined, weekday: range === '3d' ? 'short' : undefined, timeZone: settings.timeZone }).format(t) : new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: settings.timeZone }).format(t));
  const hasVisits = points.some((p) => p.visits !== undefined);

  const remove = async () => {
    if (!game) return;
    if (await confirm({ title: `Stop tracking ${name}?`, body: 'The game is removed from your list. Already-collected history stays in the backend until retention removes raw samples; daily rollups remain exportable.', confirmLabel: 'Remove', danger: true })) {
      store.remove('robloxGames', game.id);
      invalidate('roblox:');
      navigate('/roblox');
    }
  };

  return (
    <>
      <Link to="/roblox" className="mb-3 inline-flex items-center gap-1 text-[13px] text-muted hover:text-fg">
        <ArrowLeft size={14} /> Roblox studio
      </Link>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-center gap-4">
          <GameIcon g={{ name, iconUrl: s?.iconUrl ?? game?.iconUrl ?? null, universeId }} size={64} />
          <div className="min-w-0">
            <h1 className="truncate text-[24px] font-semibold tracking-[-0.025em]">{name}</h1>
            <div className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted">
              <span>{s?.creatorName ?? 'Creator unknown'}</span>
              <Badge tone={game?.role === 'owned' ? 'accent' : 'neutral'}>{game?.role === 'owned' ? 'My game' : 'Watched'}</Badge>
              {s ? <FreshBadge g={s} interval={interval} /> : null}
              {game && !game.tracking ? <Badge tone="warn">Collection paused</Badge> : null}
            </div>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {placeId ? (
            <a href={`https://www.roblox.com/games/${placeId}`} target="_blank" rel="noopener noreferrer" className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-line bg-raised px-3 text-[13px] font-medium hover:bg-hover">
              <ExternalLink size={14} /> Open on Roblox
            </a>
          ) : null}
          {game ? (
            <>
              <Button icon={game.tracking ? Pause : Play} onClick={() => store.update<RobloxGame>('robloxGames', game.id, { tracking: !game.tracking })}>
                {game.tracking ? 'Pause' : 'Resume'}
              </Button>
              <Button variant="ghost" icon={Trash2} onClick={remove} aria-label="Stop tracking" />
            </>
          ) : null}
        </div>
      </div>

      {avail === 'unavailable' ? <Notice tone="warn" className="mb-4">Live stats need the cloud backend.</Notice> : null}
      {s?.lastError ? <Notice tone="warn" className="mb-4">Last collection error: {s.lastError}. Retrying automatically.</Notice> : null}

      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi icon={Users} tone="pos" label="Playing now" value={formatNumber(s?.playing)} hint={s?.maxPlayers ? `Max ${s.maxPlayers} per server` : undefined} />
        <Kpi icon={Trophy} tone="accent" label="Observed peak today" value={formatNumber(s?.peakToday)} hint={`Week ${formatNumber(s?.peakWeek)} · Month ${formatNumber(s?.peakMonth)}`} />
        <Kpi icon={Eye} tone="info" label="Visits" value={formatNumber(s?.visits, { compact: true })} hint={s?.visitsDelta24h ? `+${formatNumber(s.visitsDelta24h)} in 24h` : undefined} />
        <Kpi icon={ThumbsUp} tone="warn" label="Approval" value={appr === null ? '—' : formatPercent(appr, 1)} hint={s ? `${formatNumber(s.upVotes, { compact: true })} up · ${formatNumber(s.downVotes, { compact: true })} down` : undefined} />
      </div>

      <div className="mt-4 grid gap-4 xl:grid-cols-3">
        <Panel
          title="Concurrent players"
          subtitle={range === '24h' || range === '3d' ? `Raw samples (~every ${interval} min)` : range === '7d' || range === '30d' ? 'Hourly observed peak' : 'Daily observed peak'}
          className="xl:col-span-2"
          actions={<Segmented size="xs" value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r, label: r.toUpperCase() }))} />}
        >
          {history.loading && !points.length ? (
            <div className="skeleton h-[240px] rounded-lg" />
          ) : (
            <AreaChart data={points} x={(p) => String(p.t)} series={[{ key: 'p', label: 'Players', value: (p) => p.max ?? p.playing, color: 'var(--z-pos)', area: true }]} formatY={(v) => formatNumber(v, { compact: true })} formatX={(l) => fmtT(Number(l))} formatTooltipX={(l) => formatDateTime(Number(l))} height={240} emptyLabel={avail === 'unavailable' ? 'Requires the cloud backend' : 'No samples yet for this range'} />
          )}
        </Panel>
        <Panel title="Records & details">
          <div className="grid grid-cols-2 gap-2">
            <Stat label="Observed record" value={formatNumber(s?.recordPeak)} hint={s?.recordPeakAt ? formatDateTime(s.recordPeakAt) : undefined} />
            <Stat label="Avg today" value={formatNumber(s?.avgToday === null || s?.avgToday === undefined ? null : Math.round(s.avgToday))} hint={`7-day avg ${formatNumber(s?.avgWeek === null || s?.avgWeek === undefined ? null : Math.round(s.avgWeek))}`} />
            <Stat label="Favorites" value={<span className="inline-flex items-center gap-1"><Heart size={12} />{formatNumber(s?.favorites, { compact: true })}</span>} />
            <Stat label="Universe ID" value={<span className="num text-[13px]">{universeId}</span>} hint={placeId ? `Place ${placeId}` : undefined} />
            <Stat label="Created" value={s?.createdAt ? formatDate(s.createdAt.slice(0, 10), 'short') : '—'} />
            <Stat label="Last updated on Roblox" value={s?.updatedAt ? formatDate(s.updatedAt.slice(0, 10), 'short') : '—'} />
          </div>
          <p className="mt-3 text-xs text-faint">Observed values come from periodic samples and can miss brief spikes. Roblox’s own recorded peak is available via Open Cloud analytics.</p>
        </Panel>
      </div>

      {hasVisits ? (
        <Panel title="Visits over time" className="mt-4">
          <AreaChart data={points.filter((p) => p.visits !== undefined)} x={(p) => String(p.t)} series={[{ key: 'v', label: 'Visits', value: (p) => p.visits ?? null, color: 'var(--z-info)' }]} formatY={(v) => formatNumber(v, { compact: true, digits: 3 })} formatX={(l) => fmtT(Number(l))} formatTooltipX={(l) => formatDateTime(Number(l))} zeroBased={false} height={180} />
        </Panel>
      ) : null}

      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        <Panel title="Recorded analytics" subtitle="Manual / imported / Open Cloud entries" icon={BarChart3}>
          {metrics.length ? (
            <AreaChart
              data={metrics}
              x={(m) => m.date}
              series={[
                { key: 'dau', label: 'DAU', value: (m) => m.dau ?? null, color: 'var(--z-accent)', area: true },
                { key: 'rev', label: 'Revenue (R$)', value: (m) => m.revenueRobux ?? null, color: 'var(--z-warn)' },
              ]}
              formatY={(v) => formatNumber(v, { compact: true })}
              formatX={(l) => formatDate(l, 'short')}
              height={200}
            />
          ) : (
            <EmptyState compact title="No analytics recorded" body="Add DAU, revenue and retention under Roblox studio → Analytics, or fetch from Open Cloud below." />
          )}
        </Panel>
        <Panel title="Robux for this game">
          <div className="grid grid-cols-2 gap-3">
            <Stat label="Earned" value={`R$ ${formatNumber(fin.earned)}`} />
            <Stat label="Spent" value={`R$ ${formatNumber(fin.spentRobux)}`} />
            <Stat label="Net" value={`R$ ${formatNumber(fin.netRobux)}`} />
            <Stat label="Est. DevEx value of net" value={<Money value={Math.round(Math.max(0, fin.netRobux) * settings.devexRate * 100)} />} hint="Estimate" />
          </div>
        </Panel>
      </div>

      {game?.role === 'owned' ? <OpenCloud universeId={universeId} cloud={avail === 'cloud'} /> : null}

      {game ? (
        <Panel title="Notes & links" className="mt-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Linked development project">
              <Select value={game.projectId ?? ''} onChange={(e) => store.update<RobloxGame>('robloxGames', game.id, { projectId: e.target.value || undefined })} placeholder="None" options={projects.map((p) => ({ value: p.id, label: p.name }))} />
            </Field>
            <Field label="Role">
              <Select value={game.role} onChange={(e) => store.update<RobloxGame>('robloxGames', game.id, { role: e.target.value as RobloxGame['role'] })} options={[{ value: 'owned', label: 'My game' }, { value: 'competitor', label: 'Competitor / watch' }]} />
            </Field>
            <Field label="Notes" className="sm:col-span-2">
              <Textarea defaultValue={game.notes ?? ''} rows={3} onBlur={(e) => e.target.value !== (game.notes ?? '') && store.update<RobloxGame>('robloxGames', game.id, { notes: e.target.value })} placeholder="Update plans, ideas, observations…" />
            </Field>
          </div>
        </Panel>
      ) : null}
    </>
  );
}

/** Fetches a private metric through the backend (API key stays server-side) and stores it as labeled entries. */
function OpenCloud({ universeId, cloud }: { universeId: number; cloud: boolean }) {
  const [metric, setMetric] = useState<string>(OC_METRICS[0][0]);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<string>('');
  const run = async () => {
    setBusy(true);
    setResult('');
    try {
      const res = await api.post<{ status: number; result: unknown }>('/api/roblox/analytics', { universeId, metric, granularity: 'OneDay' }, 30000);
      if (res.status === 202) {
        setResult('Roblox accepted the query and is still computing it (HTTP 202). Try again in a minute.');
      } else {
        const saved = saveOpenCloud(universeId, metric, res.result);
        setResult(saved > 0 ? `Saved ${saved} daily values as Open Cloud entries.` : `Roblox responded, but ZONA didn’t recognize the data shape, so nothing was saved. Raw response: ${JSON.stringify(res.result).slice(0, 400)}`);
      }
    } catch (e) {
      setResult(e instanceof ApiError ? (e.code === 'not_configured' ? 'No Open Cloud key is configured on the backend. See INTEGRATIONS.md → Roblox Open Cloud.' : e.message || e.code) : 'Request failed.');
    }
    setBusy(false);
  };
  return (
    <Panel title="Open Cloud analytics" subtitle="Optional · requires a backend API key" icon={CloudDownload} className="mt-4">
      <div className="flex flex-wrap items-end gap-2">
        <Field label="Metric" className="min-w-[220px]">
          <Select value={metric} onChange={(e) => setMetric(e.target.value)} options={OC_METRICS.map(([value, label]) => ({ value, label }))} />
        </Field>
        <Button icon={CloudDownload} loading={busy} disabled={!cloud} onClick={run}>
          Fetch last 30 days
        </Button>
      </div>
      {result ? <p className="mt-3 text-[13px] text-muted">{result}</p> : null}
      <p className="mt-3 text-xs text-faint">Uses Roblox’s Analytics Query API (scope universe.analytics:read). This integration has not been verified against a live key in this build; responses ZONA can’t parse are shown raw and not saved.</p>
    </Panel>
  );
}

/** Best-effort parse of the Analytics Query API response into daily RobloxMetric entries. */
function saveOpenCloud(universeId: number, metric: string, result: unknown): number {
  const field: Partial<Record<string, keyof RobloxMetric>> = { DailyActiveUsers: 'dau', DailyRevenue: 'revenueRobux', ForwardD1Retention: 'd1Retention', ForwardD7Retention: 'd7Retention', AverageSessionLengthMinutes: 'avgSessionMin', PayingUsersCVR: 'payerConversion' };
  const key = field[metric];
  if (!key) return 0;
  const values: { date: string; value: number }[] = [];
  const walk = (node: unknown, depth: number) => {
    if (depth > 6 || !node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      node.forEach((n) => walk(n, depth + 1));
      return;
    }
    const o = node as Record<string, unknown>;
    const time = o.time ?? o.timestamp ?? o.date;
    const value = o.value ?? o.metricValue;
    if (typeof time === 'string' && typeof value === 'number' && Number.isFinite(value)) values.push({ date: time.slice(0, 10), value });
    else Object.values(o).forEach((v) => walk(v, depth + 1));
  };
  walk(result, 0);
  if (!values.length) return 0;
  const existing = store.list<RobloxMetric>('robloxMetrics');
  store.batch(() => {
    for (const v of values) {
      const id = `oc-${universeId}-${v.date}`;
      const cur = existing.find((m) => m.id === id);
      store.put<RobloxMetric>('robloxMetrics', id, { ...(cur ?? { universeId, date: v.date }), universeId, date: v.date, [key]: v.value, source: 'open_cloud' } as RobloxMetric);
    }
  });
  toast(`Saved ${values.length} values`, { tone: 'success' });
  return values.length;
}
