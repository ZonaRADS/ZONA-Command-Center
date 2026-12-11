import { useMemo, useRef, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, Plus, Radio, Settings2, X } from 'lucide-react';
import { useSettings, updateSettings } from '@/data/settings';
import { useLivePrices, type PriceSnapshot } from '@/data/livePrices';
import { DEFAULT_WATCHLIST, MAX_WATCH, type Tick, type WatchItem, type WatchKind, formatPrice, parseWatchInput } from '@/domain/market';
import { useBoot } from '@/app/session';
import { Sparkline } from '@/components/charts';
import { Badge, Button, IconButton, Notice, Panel, Segmented } from '@/components/ui/primitives';
import { Dialog } from '@/components/ui/overlay';
import { Field, Input } from '@/components/ui/form';
import { cn } from '@/lib/cn';

const pct = (v: number | null) => (v === null ? '—' : `${v >= 0 ? '+' : ''}${v.toFixed(2)}%`);

/** Streaming crypto prices (exchange WebSocket) and polled stock quotes, for the dashboard. */
export function LivePrices() {
  const settings = useSettings();
  const boot = useBoot();
  const list: WatchItem[] = settings.watchlist?.length ? settings.watchlist : DEFAULT_WATCHLIST;
  const crypto = useMemo(() => list.filter((w) => w.kind === 'crypto').map((w) => w.symbol), [list]);
  const stocks = useMemo(() => list.filter((w) => w.kind === 'stock').map((w) => w.symbol), [list]);
  const cloud = boot.phase === 'ready' && boot.mode === 'real' && boot.backend === 'cloud';
  const snap = useLivePrices(crypto, stocks, cloud);
  const [editing, setEditing] = useState(false);

  return (
    <Panel
      title="Live prices"
      icon={Radio}
      actions={
        <div className="flex items-center gap-1.5">
          <FeedBadge snap={snap} hasCrypto={crypto.length > 0} />
          <IconButton label="Edit watchlist" icon={Settings2} size="sm" onClick={() => setEditing(true)} />
        </div>
      }
      padded={false}
    >
      <ul className="divide-y divide-line">
        {list.map((w) => (
          <PriceRow key={`${w.kind}:${w.symbol}`} item={w} tick={snap.ticks.get(w.symbol)} history={snap.history.get(w.symbol) ?? []} snap={snap} cloud={cloud} />
        ))}
      </ul>
      {stocks.length && snap.stocks.state === 'not_configured' ? (
        <p className="border-t border-line px-4 py-2.5 text-xs text-faint sm:px-5">Stock quotes need a free Finnhub API key set as the FINNHUB_API_KEY secret (Settings → Integrations).</p>
      ) : null}
      <WatchlistDialog open={editing} onClose={() => setEditing(false)} list={list} />
    </Panel>
  );
}

function FeedBadge({ snap, hasCrypto }: { snap: PriceSnapshot; hasCrypto: boolean }) {
  if (!hasCrypto) return null;
  const s = snap.crypto.state;
  if (s === 'live')
    return (
      <Badge tone="pos">
        <span className="relative mr-0.5 flex h-1.5 w-1.5">
          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-pos opacity-60 motion-reduce:hidden" />
          <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-pos" />
        </span>
        Live · {snap.crypto.source}
      </Badge>
    );
  if (s === 'offline') return <Badge tone="neg">Offline</Badge>;
  if (s === 'idle') return <Badge tone="neutral">Paused</Badge>;
  return <Badge tone="warn">{s === 'connecting' ? 'Connecting…' : 'Reconnecting…'}</Badge>;
}

function PriceRow({ item, tick, history, snap, cloud }: { item: WatchItem; tick?: Tick; history: number[]; snap: PriceSnapshot; cloud: boolean }) {
  const prev = useRef<{ price: number; dir: 'up' | 'down' | null }>({ price: 0, dir: null });
  if (tick && tick.price !== prev.current.price) {
    prev.current = { price: tick.price, dir: prev.current.price ? (tick.price > prev.current.price ? 'up' : 'down') : null };
  }
  const dir = prev.current.dir;
  const change = tick?.changePct24h ?? null;
  const up = (change ?? 0) >= 0;
  const status =
    item.kind === 'crypto'
      ? tick
        ? `${tick.source} · ${new Date(tick.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit', second: '2-digit' })}`
        : 'Waiting for first trade…'
      : !cloud
        ? 'Stocks need the cloud backend'
        : snap.stocks.state === 'not_configured'
          ? 'Not configured'
          : snap.stocks.state === 'rate_limited'
            ? 'Rate limited, retrying'
            : tick
              ? `${tick.source} · quote ${new Date(tick.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} · refreshes every 20 s`
              : 'Loading…';
  return (
    <li className="flex items-center gap-3 px-4 py-3 sm:px-5">
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          <span className="font-semibold tracking-[-0.01em]">{item.symbol}</span>
          <span className="text-[11px] uppercase tracking-wide text-faint">{item.kind === 'crypto' ? 'USD' : 'Stock'}</span>
        </div>
        <div className="truncate text-xs text-faint">{status}</div>
      </div>
      <Sparkline values={history} width={84} height={28} color={up ? 'var(--z-pos)' : 'var(--z-neg)'} className="hidden shrink-0 sm:block" />
      <div className="shrink-0 text-right">
        <div className={cn('num text-[15px] font-semibold transition-colors duration-300', dir === 'up' ? 'text-pos' : dir === 'down' ? 'text-neg' : 'text-fg')} aria-live="off">
          {tick ? formatPrice(tick.price) : '—'}
        </div>
        <div className={cn('num inline-flex items-center gap-0.5 text-xs', change === null ? 'text-faint' : up ? 'text-pos' : 'text-neg')}>
          {change === null ? null : up ? <ArrowUpRight size={12} aria-hidden /> : <ArrowDownRight size={12} aria-hidden />}
          {pct(change)} <span className="text-faint">24h</span>
        </div>
      </div>
    </li>
  );
}

function WatchlistDialog({ open, onClose, list }: { open: boolean; onClose: () => void; list: WatchItem[] }) {
  const [text, setText] = useState('');
  const [kind, setKind] = useState<WatchKind>('crypto');
  const [error, setError] = useState<string | null>(null);
  const save = (next: WatchItem[]) => updateSettings({ watchlist: next });
  const add = () => {
    const item = parseWatchInput(text, kind);
    if (!item) return setError(kind === 'crypto' ? 'Use a coin symbol such as BTC or ETH.' : 'Use a ticker such as AAPL or MSFT.');
    if (list.some((w) => w.symbol === item.symbol && w.kind === item.kind)) return setError(`${item.symbol} is already on the list.`);
    if (list.length >= MAX_WATCH) return setError(`Up to ${MAX_WATCH} symbols.`);
    save([...list, item]);
    setText('');
    setError(null);
  };
  return (
    <Dialog open={open} onClose={onClose} title="Live prices watchlist" description="Crypto streams live from public exchange feeds. Stock quotes are polled through your Worker." size="sm">
      <div className="flex flex-col gap-4">
        <ul className="flex flex-col gap-1.5">
          {list.map((w) => (
            <li key={`${w.kind}:${w.symbol}`} className="flex items-center justify-between rounded-md bg-raised px-3 py-2 text-[13px] ring-1 ring-line">
              <span>
                <b>{w.symbol}</b> <span className="text-faint">· {w.kind === 'crypto' ? 'Crypto' : 'Stock'}</span>
              </span>
              <IconButton label={`Remove ${w.symbol}`} icon={X} size="xs" onClick={() => save(list.filter((x) => x !== w))} />
            </li>
          ))}
        </ul>
        <div className="flex flex-col gap-2">
          <Segmented value={kind} onChange={setKind} label="Symbol type" options={[{ value: 'crypto', label: 'Crypto' }, { value: 'stock', label: 'Stock' }]} />
          <div className="flex items-end gap-2">
            <Field label="Symbol" error={error} className="flex-1">
              <Input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && add()} placeholder={kind === 'crypto' ? 'ETH' : 'AAPL'} maxLength={12} />
            </Field>
            <Button icon={Plus} onClick={add}>
              Add
            </Button>
          </div>
        </div>
        <Notice tone="info">
          Crypto prices come straight from Coinbase (or Kraken as a fallback) to this device, updating on every trade while ZONA is open. Your device connects to the exchange directly, so the exchange sees your IP address; no account or key is used. Free stock quotes are refreshed every 20 seconds and may be delayed by the provider.
        </Notice>
      </div>
    </Dialog>
  );
}
