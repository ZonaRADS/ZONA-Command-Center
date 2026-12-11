import { useMemo, useState } from 'react';
import { Briefcase, Eye, LineChart, Plus, Radio, RefreshCw } from 'lucide-react';
import { formatDate, formatDateTime } from '@/lib/dates';
import { formatNumber, formatPercent } from '@/lib/money';
import { store, useCollection } from '@/data/store';
import { api } from '@/data/api';
import { useBoot } from '@/app/session';
import { useLivePrices } from '@/data/livePrices';
import type { Account, Holding, InvestmentTx, WatchItem } from '@/data/types';
import { currentPrice, holdingValue, portfolioSummary, positions } from '@/domain/investments';
import { BarList, Donut, SERIES_COLORS } from '@/components/charts';
import { CollectionView, type Column } from '@/components/crud/CollectionView';
import { RecordDialog } from '@/components/crud/fields';
import { Badge, Button, EmptyState, Kpi, Money, PageHeader, Panel, Tabs } from '@/components/ui/primitives';
import { toast } from '@/components/ui/overlay';
import { holdingFields, investmentTxFields, watchFields } from '@/modules/schemas';
import { useFmt, useTab } from '@/modules/common';

const TABS = ['portfolio', 'activity', 'watchlist'] as const;
const LABELS = { portfolio: 'Portfolio', activity: 'Activity', watchlist: 'Watchlist' };
const TYPE_LABEL: Record<Holding['assetType'], string> = { stock: 'Stocks', etf: 'ETFs', crypto: 'Crypto', fund: 'Funds', bond: 'Bonds', other: 'Other' };

export default function InvestmentsPage() {
  const [tab, setTab] = useTab(TABS, 'portfolio');
  return (
    <>
      <PageHeader eyebrow="Money" title="Investments" subtitle="Holdings you record, valued with prices you enter or delayed CoinGecko crypto prices. Not brokerage-synced; not financial advice.">
        <Tabs value={tab} onChange={setTab} tabs={TABS.map((t) => ({ value: t, label: LABELS[t] }))} />
      </PageHeader>
      <div key={tab} className="animate-fade-in">
        {tab === 'portfolio' && <Portfolio />}
        {tab === 'activity' && <Activity />}
        {tab === 'watchlist' && <Watchlist />}
      </div>
    </>
  );
}

async function refreshCrypto(holdings: (Holding & { id: string })[]) {
  const ids = [...new Set(holdings.filter((h) => h.priceSource === 'coingecko' && h.coingeckoId).map((h) => h.coingeckoId!.toLowerCase()))];
  if (!ids.length) return toast('No CoinGecko holdings', { tone: 'info', body: 'Set a holding’s price source to CoinGecko and add its id (e.g. bitcoin).' });
  try {
    const res = await api.get<{ prices: Record<string, { usd?: number; last_updated_at?: number }>; cachedAt: number; source: string }>(`/api/prices/crypto?ids=${encodeURIComponent(ids.join(','))}`);
    let n = 0;
    store.batch(() => {
      for (const h of holdings) {
        const p = h.coingeckoId ? res.prices[h.coingeckoId.toLowerCase()] : undefined;
        if (p?.usd !== undefined) {
          store.update<Holding>('holdings', h.id, { lastPrice: Math.round(p.usd * 100), lastPriceAt: (p.last_updated_at ?? Math.floor(res.cachedAt / 1000)) * 1000, lastPriceSource: 'CoinGecko (delayed)' });
          n++;
        }
      }
    });
    toast(`Updated ${n} crypto ${n === 1 ? 'price' : 'prices'}`, { tone: 'success', body: `Source: CoinGecko, as of ${formatDateTime(res.cachedAt)}.` });
  } catch (e) {
    toast('Price refresh failed', { tone: 'error', body: e instanceof Error && e.message ? e.message : 'The price service is unavailable. Existing prices were kept.' });
  }
}

function Portfolio() {
  const holdings = useCollection<Holding>('holdings');
  const txs = useCollection<InvestmentTx>('investmentTx');
  const accounts = useCollection<Account>('accounts');
  const boot = useBoot();
  const fmt = useFmt();
  const [editing, setEditing] = useState<string | null | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const summary = useMemo(() => portfolioSummary(holdings, txs), [holdings, txs]);
  const pos = useMemo(() => positions(holdings, txs), [holdings, txs]);
  const cloud = boot.phase === 'ready' && boot.mode === 'real' && boot.backend === 'cloud';
  // Crypto holdings stream live prices from the public exchange feed while this page is open.
  const liveSymbols = useMemo(() => [...new Set(holdings.filter((h) => h.assetType === 'crypto').map((h) => h.symbol.toUpperCase()).filter((s) => /^[A-Z0-9]{2,10}$/.test(s)))], [holdings]);
  const live = useLivePrices(liveSymbols, [], false);
  const liveMinor = (h: Holding) => {
    const t = h.assetType === 'crypto' ? live.ticks.get(h.symbol.toUpperCase()) : undefined;
    return t ? { price: Math.round(t.price * 100), source: t.source, at: t.at } : null;
  };
  const saveLive = () => {
    let n = 0;
    store.batch(() => {
      for (const h of holdings) {
        const l = liveMinor(h);
        if (!l) continue;
        n++;
        if (h.priceSource === 'coingecko') store.update<Holding>('holdings', h.id, { lastPrice: l.price, lastPriceAt: l.at, lastPriceSource: `${l.source} (live)` });
        else store.update<Holding>('holdings', h.id, { manualPrice: l.price, priceDate: new Date(l.at).toISOString().slice(0, 10) });
      }
    });
    toast(`Saved ${n} live ${n === 1 ? 'price' : 'prices'}`, { tone: 'success', body: 'Portfolio value and net worth now use them.' });
  };

  if (!holdings.length) {
    return <EmptyState icon={LineChart} title="No holdings yet" body="Add a holding (stock, ETF, fund, crypto), then record buys, sells and dividends. Link each holding to its brokerage or retirement account so net worth counts it once." action={<Button variant="primary" icon={Plus} onClick={() => setEditing(null)}>Add holding</Button>} />;
  }
  const alloc = Object.entries(summary.byType)
    .filter(([, v]) => v > 0)
    .map(([k, v], i) => ({ label: TYPE_LABEL[k as Holding['assetType']] ?? k, value: v, color: SERIES_COLORS[i % SERIES_COLORS.length] }));
  const rows = holdings
    .map((h) => {
      const p = pos.get(h.id)!;
      const l = liveMinor(h);
      const value = l ? Math.round(l.price * p.quantity) : holdingValue(h, p.quantity);
      return { h, p, value, price: l ? { price: l.price, source: `Live · ${l.source}`, at: l.at, delayed: false } : currentPrice(h), gain: value - p.costBasis, live: !!l };
    })
    .sort((a, b) => b.value - a.value);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
        <Kpi icon={LineChart} tone="accent" label="Portfolio value" value={<Money value={summary.value} noCents />} hint="At latest recorded prices" />
        <Kpi label="Unrealized gain" value={<Money value={summary.unrealized} sign noCents colored />} hint={summary.unrealizedPct !== null ? formatPercent(summary.unrealizedPct, 1, true) : undefined} />
        <Kpi label="Realized gain" value={<Money value={summary.realized} sign noCents colored />} hint="From recorded sales (average cost)" />
        <Kpi label="Dividends" value={<Money value={summary.dividends} noCents />} hint={`Cost basis ${fmt.money(summary.costBasis, true)}`} />
      </div>
      <div className="grid gap-4 xl:grid-cols-3">
        <Panel
          title="Holdings"
          className="xl:col-span-2"
          padded={false}
          actions={
            <>
              <Button
                size="sm"
                icon={RefreshCw}
                loading={busy}
                disabled={!cloud}
                title={cloud ? 'Fetch delayed crypto prices from CoinGecko' : 'Requires the cloud backend'}
                onClick={async () => {
                  setBusy(true);
                  await refreshCrypto(holdings);
                  setBusy(false);
                }}
              >
                Crypto prices
              </Button>
              {rows.some((r) => r.live) ? (
                <Button size="sm" icon={Radio} onClick={saveLive} title="Store the live prices so portfolio value and net worth use them">
                  Save live prices
                </Button>
              ) : null}
              <Button size="sm" variant="primary" icon={Plus} onClick={() => setEditing(null)}>
                Holding
              </Button>
            </>
          }
        >
          <div className="overflow-x-auto" tabIndex={0} role="region" aria-label="Holdings">
            <table className="w-full text-[13px]">
              <thead className="text-left text-xs text-faint">
                <tr className="border-b border-line">
                  <th className="px-4 py-2 font-medium sm:px-5">Holding</th>
                  <th className="hidden px-2 py-2 text-right font-medium sm:table-cell">Quantity</th>
                  <th className="hidden px-2 py-2 text-right font-medium md:table-cell">Price</th>
                  <th className="px-2 py-2 text-right font-medium">Value</th>
                  <th className="px-4 py-2 text-right font-medium sm:px-5">Gain</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {rows.map(({ h, p, value, price, gain, live: isLive }) => (
                  <tr key={h.id} className="cursor-pointer hover:bg-hover" onClick={() => setEditing(h.id)}>
                    <td className="px-4 py-2.5 sm:px-5">
                      <div className="font-semibold">{h.symbol}</div>
                      <div className="max-w-[200px] truncate text-xs text-faint">
                        {h.name}
                        {h.accountId ? ` · ${accounts.find((a) => a.id === h.accountId)?.name ?? ''}` : ''}
                      </div>
                    </td>
                    <td className="num hidden px-2 py-2.5 text-right text-muted sm:table-cell">{formatNumber(p.quantity, { digits: p.quantity < 10 ? 4 : 2 })}</td>
                    <td className="hidden px-2 py-2.5 text-right md:table-cell">
                      {price.price === null ? (
                        <Badge tone="warn">No price</Badge>
                      ) : (
                        <span className="inline-flex items-center gap-1.5">
                          {isLive ? <span className="h-1.5 w-1.5 rounded-full bg-pos" aria-hidden /> : null}
                          <Money value={price.price} />
                        </span>
                      )}
                      <div className="text-[11px] text-faint">
                        {price.source}
                        {price.at ? ` · ${typeof price.at === 'number' ? formatDateTime(price.at) : formatDate(price.at, 'short')}` : ''}
                      </div>
                    </td>
                    <td className="px-2 py-2.5 text-right">
                      <Money value={value} />
                    </td>
                    <td className="px-4 py-2.5 text-right sm:px-5">
                      <Money value={gain} sign colored />
                      <div className="text-[11px] text-faint">{p.costBasis > 0 ? formatPercent(gain / p.costBasis, 1, true) : '—'}</div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="border-t border-line px-4 py-2.5 text-xs text-faint sm:px-5">Manual prices are as current as your last update. CoinGecko prices are delayed and may be cached up to 10 minutes. Crypto rows with a green dot are streaming live from Coinbase while this page is open; the totals above use saved prices until you choose Save live prices.</p>
        </Panel>
        <Panel title="Allocation">
          {alloc.length ? (
            <div className="flex flex-col items-center gap-4">
              <Donut sensitive data={alloc} center={<Money value={summary.value} noCents compact className="text-lg font-semibold" />} />
              <BarList sensitive items={alloc} format={(v) => fmt.money(v)} />
            </div>
          ) : (
            <EmptyState compact title="No priced holdings" />
          )}
        </Panel>
      </div>
      <RecordDialog open={editing !== undefined} onClose={() => setEditing(undefined)} collection="holdings" fields={holdingFields} title="Holding" recordId={editing} beforeSave={(d) => ({ ...d, symbol: String(d.symbol ?? '').toUpperCase().trim() })} />
    </div>
  );
}

function Activity() {
  const holdings = useCollection<Holding>('holdings');
  const sym = (id: string) => holdings.find((h) => h.id === id)?.symbol ?? '—';
  const fields = useMemo(() => investmentTxFields(), []);
  const total = (t: InvestmentTx) => (t.kind === 'dividend' ? t.price : Math.round(t.quantity * t.price) + (t.kind === 'buy' ? t.fees : -t.fees));
  const columns: Column<InvestmentTx>[] = [
    { key: 'date', label: 'Date', render: (t) => formatDate(t.date, 'short'), sortValue: (t) => t.date },
    { key: 'holding', label: 'Holding', render: (t) => <span className="font-semibold">{sym(t.holdingId)}</span>, sortValue: (t) => sym(t.holdingId), csv: (t) => sym(t.holdingId) },
    { key: 'kind', label: 'Type', render: (t) => <Badge tone={t.kind === 'buy' ? 'info' : t.kind === 'sell' ? 'warn' : 'pos'}>{t.kind}</Badge> },
    { key: 'quantity', label: 'Quantity', align: 'right', render: (t) => (t.kind === 'dividend' ? '—' : formatNumber(t.quantity, { digits: 4 })), hideOnMobile: true },
    { key: 'total', label: 'Total', align: 'right', render: (t) => <Money value={total(t)} />, sortValue: total },
  ];
  if (!holdings.length) return <EmptyState icon={Briefcase} title="Add a holding first" body="Activity records buys, sells and dividends for your holdings." />;
  return (
    <CollectionView<InvestmentTx>
      collection="investmentTx"
      title="Investment transaction"
      plural="Investment transactions"
      fields={fields}
      columns={columns}
      defaultSort={{ key: 'date', dir: 'desc' }}
      filters={[{ key: 'h', label: 'Holdings', options: holdings.map((h) => ({ value: h.id, label: h.symbol })), get: (t) => t.holdingId }]}
      mobileRow={(t) => ({ title: `${t.kind === 'buy' ? 'Bought' : t.kind === 'sell' ? 'Sold' : 'Dividend'} ${sym(t.holdingId)}`, subtitle: formatDate(t.date, 'short'), right: <Money value={total(t)} /> })}
      emptyIcon={Briefcase}
      emptyBody="Record buys, sells and dividends. Gains use the average-cost method."
    />
  );
}

function Watchlist() {
  const columns: Column<WatchItem>[] = [
    { key: 'symbol', label: 'Symbol', render: (w) => <span className="font-semibold">{w.symbol}</span> },
    { key: 'assetType', label: 'Type', render: (w) => TYPE_LABEL[w.assetType] },
    { key: 'targetPrice', label: 'Target', align: 'right', render: (w) => <Money value={w.targetPrice} /> },
    { key: 'notes', label: 'Notes', render: (w) => <span className="text-muted">{w.notes}</span>, hideOnMobile: true },
  ];
  return (
    <CollectionView<WatchItem>
      collection="watchlist"
      title="Watchlist item"
      plural="Watchlist"
      fields={watchFields}
      columns={columns}
      search={(w) => `${w.symbol} ${w.notes ?? ''}`}
      mobileRow={(w) => ({ title: w.symbol, subtitle: TYPE_LABEL[w.assetType], right: <Money value={w.targetPrice} /> })}
      emptyIcon={Eye}
      emptyBody="Keep a list of securities you’re researching, with optional target prices and notes."
      dialog={{ beforeSave: (d) => ({ ...d, symbol: String(d.symbol ?? '').toUpperCase().trim() }) }}
    />
  );
}
